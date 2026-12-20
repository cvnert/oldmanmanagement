package httpapi

import (
	"anyi/internal/care"
	"encoding/json"
	"net/http"
)

func (s server) measurements(w http.ResponseWriter, r *http.Request) {
	id, err := targetID(r)
	if err != nil {
		fail(w, 400, "无效编号")
		return
	}
	if r.Method == http.MethodGet {
		data, err := care.Measurements(r.Context(), s.db, s.user.Site, id)
		if err != nil {
			dbError(w, err)
			return
		}
		send(w, data)
		return
	}
	var m care.Measurement
	if json.NewDecoder(r.Body).Decode(&m) != nil {
		fail(w, 400, "请检查测量数据格式")
		return
	}
	if msg := m.Validate(); msg != "" {
		fail(w, 400, msg)
		return
	}
	saved, err := care.SaveMeasurement(r.Context(), s.db, s.user.Site, s.user.ID, id, m)
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, map[string]int{"id": saved})
}
