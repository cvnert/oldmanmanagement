package httpapi

import (
	_ "embed"
	"encoding/json"
	"net/http"
)

//go:embed dashboard.sql
var dashboardSQL string

func (s server) dashboard(w http.ResponseWriter, r *http.Request) {
	var result json.RawMessage
	err := s.db.QueryRow(r.Context(), dashboardSQL, s.user.Site, s.user.ID, s.user.Root, r.URL.Query().Get("scope") == "all").Scan(&result)
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, result)
}
