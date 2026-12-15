package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"testing"

	"github.com/jackc/pgx/v5"

	"anyi/internal/identity"
	"anyi/internal/postgres"
)

func TestStaffAccess(t *testing.T) {
	for _, c := range []struct {
		addr, host, origin string
		allowed            bool
	}{
		{"127.0.0.1:9001", "localhost:3180", "http://localhost:3180", true},
		{"192.168.1.2:9001", "localhost:3180", "", false},
		{"127.0.0.1:9001", "192.168.1.2:3180", "", false},
		{"127.0.0.1:9001", "localhost:3180", "https://example.org", false},
	} {
		r := httptest.NewRequest("GET", "/api/data", nil)
		r.RemoteAddr = c.addr
		r.Host = c.host
		r.Header.Set("Origin", c.origin)
		if isStaff(r, "") != c.allowed {
			t.Errorf("unexpected decision for %+v", c)
		}
	}
}

// Roll back all test records, including on assertion failure.
func TestCommunityFlow(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to run the browser flow")
	}
	t.Chdir("../..")
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close(ctx)
	tx, err := conn.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if err := postgres.Migrate(ctx, tx); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "INSERT INTO community.accounts(name,username,password_hash,root) VALUES('测试管理员','test.root',$1,true)", testPassword(t)); err != nil {
		t.Fatal(err)
	}
	test := httptest.NewUnstartedServer(nil)
	base := "http://" + test.Listener.Addr().String()
	test.Config.Handler = http.Handler(server{db: tx, origin: base}.routes())
	test.Start()
	defer test.Close()
	out, err := exec.Command("node", "tests/community.mjs", base).CombinedOutput()
	if err != nil {
		t.Fatalf("browser flow: %s\n%s", err, out)
	}
}

func testPassword(t *testing.T) string {
	hash, err := identity.HashPassword("Community-test-2026")
	if err != nil {
		t.Fatal(err)
	}
	return hash
}
