package httpapi

import (
	"anyi/internal/planning"
	"anyi/internal/postgres"
	"encoding/json"
	"github.com/jackc/pgx/v5"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
)

func TestSafetyFlow(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires TEST_DATABASE_URL")
	}
	ctx := t.Context()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	c, e := pgx.Connect(ctx, url)
	must(e)
	defer c.Close(ctx)
	tx, e := c.Begin(ctx)
	must(e)
	defer tx.Rollback(ctx)
	must(postgres.Migrate(ctx, tx))
	p := planning.Scope{DB: tx, Actor: "员工", Owner: "staff:1"}
	must(tx.QueryRow(ctx, "SELECT min(id) FROM community.sites").Scan(&p.Site))
	var id, device int
	must(tx.QueryRow(ctx, `INSERT INTO community.residents(site,name,age,area,sex,living,registered) VALUES($1,'测试',78,'小区','女','独居',current_date) RETURNING id`, p.Site).Scan(&id))
	must(tx.QueryRow(ctx, `INSERT INTO community.devices(resident,label,secret,expires,paired) VALUES($1,'本人','abc',now()+interval '1 day',true) RETURNING id`, id).Scan(&device))
	in := safetyInput{Resident: id, Enabled: true, Deadline: "00:00", Personal: device, Pause: "2099-01-01"}
	other := p
	other.Site++
	if safetyChange(ctx, other, in, 0) == nil {
		t.Fatal("cross-site")
	}
	other = p
	other.Worker = 88
	if safetyChange(ctx, other, in, 0) == nil {
		t.Fatal("unassigned")
	}
	must(safetyChange(ctx, p, in, 0))
	read := func(status string) string {
		t.Helper()
		data, e := safetyList(ctx, p, 0)
		must(e)
		var rows []struct {
			ID          int
			Day, Status string
		}
		must(json.Unmarshal(data, &rows))
		for _, r := range rows {
			if r.ID == id {
				if r.Status != status {
					t.Fatalf("%s vs %s", r.Status, status)
				}
				return r.Day
			}
		}
		t.Fatal("missing")
		return ""
	}
	read("暂停")
	in.Pause = ""
	must(safetyChange(ctx, p, in, 0))
	must(tickSafety(ctx, tx))
	must(tickSafety(ctx, tx))
	in.Day = read("超时待核实")
	for _, key := range []string{"WX_APP_ID", "WX_APP_SECRET", "WX_SAFETY_TEMPLATE", "WX_SAFETY_FIELD"} {
		t.Setenv(key, "test")
	}
	old := http.DefaultTransport
	mock := &mockSafetyWX{}
	http.DefaultTransport = mock
	defer func() { http.DefaultTransport = old }()
	must(subscribeSafety(ctx, tx, device, "test-code"))
	must(notifySafety(ctx, tx))
	must(notifySafety(ctx, tx))
	if mock.sent != 1 {
		t.Fatal("expected one notification", mock.sent)
	}
	in.Result = "无法联系"
	in.Note = "仅内部"
	must(safetyChange(ctx, p, in, 0))
	read("跟进中")
	f := p
	f.Resident = id
	f.Actor = "本人"
	f.Owner = "device:1"
	must(safetyChange(ctx, f, in, device))
	read("本人签到")
	if safetyChange(ctx, f, in, device) == nil {
		t.Fatal("duplicate")
	}
	data, e := safetyList(ctx, f, device)
	must(e)
	if strings.Contains(string(data), "仅内部") {
		t.Fatal("private note")
	}
}

type mockSafetyWX struct{ sent int }

func (m *mockSafetyWX) RoundTrip(r *http.Request) (*http.Response, error) {
	var body string
	switch r.URL.Path {
	case "/sns/jscode2session":
		body = `{"openid":"mock"}`
	case "/cgi-bin/stable_token":
		body = `{"access_token":"test"}`
	case "/cgi-bin/message/subscribe/send":
		m.sent++
		body = `{"errcode":0}`
	default:
		panic("unexpected request")
	}
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
}
