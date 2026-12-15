package planning

import (
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"anyi/internal/care"
	"anyi/internal/postgres"
)

func TestPlan(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires TEST_DATABASE_URL")
	}
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	ctx := t.Context()
	conn, err := pgx.Connect(ctx, url)
	check(err)
	defer conn.Close(ctx)
	tx, err := conn.Begin(ctx)
	check(err)
	defer tx.Rollback(ctx)
	check(postgres.Migrate(ctx, tx))
	s := Scope{DB: tx, Admin: true, Owner: "account:1", Actor: "管理员"}
	var worker int
	check(tx.QueryRow(ctx, "INSERT INTO community.sites(name) VALUES('预约测试') RETURNING id").Scan(&s.Site))
	check(tx.QueryRow(ctx, "INSERT INTO community.accounts(name,username,password_hash) VALUES('工作人员','worker-test','-') RETURNING id").Scan(&worker))
	_, err = tx.Exec(ctx, "INSERT INTO community.memberships VALUES($1,$2,'staff')", worker, s.Site)
	check(err)
	var instant time.Time
	check(tx.QueryRow(ctx, "SELECT now()").Scan(&instant))
	now := instant.In(care.Beijing)
	day := now.Format(time.DateOnly)
	p, err := care.SavePerson(ctx, tx, s.Site, 0, care.Person{Name: "测试", Age: 72, Area: "南苑", Sex: "男", Registered: day, Birthday: day, Living: "独居"})
	check(err)
	apply := func(c Command) int { t.Helper(); id, err := s.Apply(ctx, c); check(err); return id }
	service := apply(Command{Action: "service", Name: "陪诊", Minutes: 60, Enabled: true})
	apply(Command{Action: "worker", Worker: worker, Enabled: true, Closes: 1440, Weekdays: []int{1, 2, 3, 4, 5, 6, 7}, Services: []int{service}, Residents: []int{p}})
	c := Command{Action: "book", Service: service, Resident: p, Worker: worker, Starts: now.AddDate(0, 0, 1).Format(time.DateOnly) + "T09:00", Address: "南苑"}
	rows, err := s.Available(ctx, c)
	check(err)
	if !strings.Contains(string(rows), "工作人员") {
		t.Fatal(string(rows))
	}
	id := apply(c)
	// Exercise the database constraint independently of the availability predicate.
	nested, err := tx.Begin(ctx)
	check(err)
	_, err = nested.Exec(ctx, `INSERT INTO community.appointments(resident,worker,service,title,starts,ends,busy_until,address,note)
 SELECT resident,worker,service,title,starts,ends,busy_until,address,note FROM community.appointments WHERE id=$1`, id)
	var pg *pgconn.PgError
	if !errors.As(err, &pg) || pg.Code != "23P01" {
		t.Fatalf("missing exclusion constraint: %v", err)
	}
	check(nested.Rollback(ctx))
	denied := s
	denied.Worker = worker
	denied.Admin = false
	if _, err = denied.Apply(ctx, Command{Action: "service", Name: "未授权", Minutes: 90}); err != Invalid {
		t.Fatal(err)
	}
	other := s
	check(tx.QueryRow(ctx, "INSERT INTO community.sites(name) VALUES('其他社区预约') RETURNING id").Scan(&other.Site))
	if _, err = other.Apply(ctx, c); err != Invalid {
		t.Fatal("cross-site write", err)
	}
	_, err = tx.Exec(ctx, "INSERT INTO community.memberships VALUES($1,$2,'staff')", worker, other.Site)
	check(err)
	sid, err := other.Apply(ctx, Command{Action: "service", Name: "其他服务", Minutes: 30, Enabled: true})
	check(err)
	_, err = other.Apply(ctx, Command{Action: "worker", Worker: worker, Enabled: true, Closes: 1440, Weekdays: []int{1, 2, 3, 4, 5, 6, 7}, Services: []int{sid}})
	check(err)
	query := c
	query.Service = sid
	rows, err = other.Available(ctx, query)
	check(err)
	if string(rows) != "[]" {
		t.Fatal("worker double-booked across communities")
	}
	query.Starts = strings.Replace(query.Starts, "09:00", "10:00", 1)
	rows, err = other.Available(ctx, query)
	check(err)
	if string(rows) == "[]" {
		t.Fatal("adjacent slot blocked")
	}

	if _, err = s.Apply(ctx, c); err != Conflict {
		t.Fatal("expected conflict", err)
	}
	c.ID = id
	c.Starts = strings.Replace(c.Starts, "09:00", "09:30", 1)
	apply(c)
	c.Action = "cancel"
	apply(c)
	c.ID = 0
	c.Action = "book"
	c.ID = apply(c)
	_, err = tx.Exec(ctx, "UPDATE community.appointments SET starts=starts-interval '2 day' WHERE id=$1", c.ID)
	check(err)
	c.Action = "start"
	apply(c)
	c.Action = "finish"
	c.Reason = "已完成陪诊"
	apply(c)
	rule := apply(Command{Action: "rule", Kind: "锻炼", Resident: p, First: day, Times: []string{now.Format("15:04")}, Title: "散步", Frequency: "每天"})
	e := Command{Action: "later", Resident: p, ID: rule, Due: now.Format("2006-01-02T15:04")}
	apply(e)
	e.Action = "done"
	apply(e)
	if _, err = s.Apply(ctx, e); err != Conflict {
		t.Fatal("duplicate confirmation", err)
	}
	board, err := s.Board(ctx)
	check(err)
	for _, term := range []string{"散步", "生日快乐", "陪诊", "管理员"} {
		if !strings.Contains(string(board), term) {
			t.Fatal(string(board))
		}
	}
	s.Admin = false
	s.Resident = p
	s.Owner = "device:1"
	e.Action = "remove"
	if _, err = s.Apply(ctx, e); err != Invalid {
		t.Fatal("wrong owner", err)
	}
}
