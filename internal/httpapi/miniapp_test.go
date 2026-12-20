package httpapi

import (
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"sync"
	"testing"

	"anyi/internal/postgres"
	"github.com/jackc/pgx/v5"
)

// The optional miniapp suite runs against a transaction and never writes test data to production.
func TestMiniappFlow(t *testing.T) {
	if os.Getenv("MINIAPP_E2E") != "1" || os.Getenv("TEST_DATABASE_URL") == "" {
		t.Skip("set MINIAPP_E2E and TEST_DATABASE_URL")
	}
	t.Chdir("../..")
	ctx := t.Context()
	conn, err := pgx.Connect(ctx, os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close(ctx)
	tx, err := conn.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if err = postgres.Migrate(ctx, tx); err != nil {
		t.Fatal(err)
	}
	_, err = tx.Exec(ctx, "INSERT INTO community.accounts(name,username,password_hash,root) VALUES('小程序测试管理员','test.mini',$1,true)", testPassword(t))
	if err != nil {
		t.Fatal(err)
	}
	test := httptest.NewUnstartedServer(nil)
	base := "http://" + test.Listener.Addr().String()
	handler := server{db: tx, origin: base}.routes()
	var mu sync.Mutex
	test.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { mu.Lock(); defer mu.Unlock(); handler.ServeHTTP(w, r) })
	test.Start()
	defer test.Close()
	out, err := exec.Command("node", "miniapp/tests/integration.mjs", base).CombinedOutput()
	if err != nil {
		t.Fatalf("%s\n%s", err, out)
	}
	t.Log(string(out))
}
