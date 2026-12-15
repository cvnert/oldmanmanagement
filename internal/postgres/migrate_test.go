package postgres

import (
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
)

func TestMigrations(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires TEST_DATABASE_URL")
	}
	ctx := t.Context()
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
	for range 2 {
		if err := Migrate(ctx, tx); err != nil {
			t.Fatal(err)
		}
	}
	if err := Verify(ctx, tx); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "UPDATE community.schema_migrations SET checksum='changed' WHERE version='001_initial.sql'"); err != nil {
		t.Fatal(err)
	}
	if err := Migrate(ctx, tx); err == nil {
		t.Fatal("modified migration accepted")
	}
}
