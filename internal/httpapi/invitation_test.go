package httpapi

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"anyi/internal/postgres"
	"github.com/jackc/pgx/v5"
)

type inviteTransport struct{ t *testing.T }

func (m inviteTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	var body string
	switch r.URL.Path {
	case "/cgi-bin/stable_token":
		body = `{"access_token":"test"}`
	case "/wxa/getwxacodeunlimit":
		var payload struct{ Scene, Page string }
		if json.NewDecoder(r.Body).Decode(&payload) != nil || payload.Page != "pages/bind/index" || payload.Scene != "test-invite" {
			m.t.Fatal("wrong mini program route")
		}
		body = "\x89PNG\r\n\x1a\n"
	default:
		m.t.Fatal("unexpected WeChat request")
	}
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
}
func TestInviteMiniCode(t *testing.T) {
	t.Setenv("WX_APP_ID", "test")
	t.Setenv("WX_APP_SECRET", "test")
	old := http.DefaultTransport
	http.DefaultTransport = inviteTransport{t}
	defer func() { http.DefaultTransport = old }()
	if !strings.HasPrefix(miniCode(t.Context(), "test-invite"), "data:image/png;base64,") {
		t.Fatal("missing image")
	}
}
func TestExpiredInvitation(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires TEST_DATABASE_URL")
	}
	ctx := t.Context()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	conn, err := pgx.Connect(ctx, url)
	must(err)
	defer conn.Close(ctx)
	tx, err := conn.Begin(ctx)
	must(err)
	defer tx.Rollback(ctx)
	must(postgres.Migrate(ctx, tx))
	invite := strings.Repeat("A", 26)
	_, err = tx.Exec(ctx, `WITH r AS (INSERT INTO community.residents(site,name,age,area,sex,living,registered,token)
 SELECT min(id),'测试',70,'测试','女','独居',current_date,'test-invite' FROM community.sites RETURNING id)
 INSERT INTO community.devices(resident,label,secret,expires) SELECT id,'本人',$1,now()-interval '1 second' FROM r`, digest("invite:"+invite))
	must(err)
	req := httptest.NewRequest("POST", "/api/family", bytes.NewBufferString(`{"mode":"redeem","invite":"`+invite+`"}`))
	res := httptest.NewRecorder()
	server{db: tx}.family(res, req)
	if res.Code != 410 || res.Header().Get("Set-Cookie") != "" {
		t.Fatal("expired invitation accepted", res.Code)
	}
}
