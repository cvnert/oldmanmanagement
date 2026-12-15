package httpapi

import (
	"context"
	"net/http/httptest"
	"testing"

	"github.com/jackc/pgx/v5"

	"anyi/internal/config"
	"anyi/internal/postgres"
)

type unavailable struct{ postgres.DB }
type unavailableRow struct{}

func (unavailableRow) Scan(...any) error                             { return context.DeadlineExceeded }
func (unavailable) QueryRow(context.Context, string, ...any) pgx.Row { return unavailableRow{} }

func TestHealth(t *testing.T) {
	handler := New(unavailable{}, config.Config{})
	for path, status := range map[string]int{"/livez": 204, "/readyz": 503} {
		out := httptest.NewRecorder()
		handler.ServeHTTP(out, httptest.NewRequest("GET", path, nil))
		if out.Code != status {
			t.Errorf("%s returned %d", path, out.Code)
		}
	}
}
