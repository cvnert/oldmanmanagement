package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"

	"anyi/internal/planning"
)

func (s server) scope() planning.Scope {
	u := s.user
	p := planning.Scope{DB: s.db, Site: u.Site, Owner: planning.StaffOwner(u.ID), Actor: u.Name, Admin: u.Allows("admin")}
	if u.Role == "caregiver" {
		p.Worker = u.ID
	}
	return p
}
func respondPlan(w http.ResponseWriter, result any, err error) {
	var v videoFailure
	switch {
	case err == nil:
		send(w, result)
	case errors.As(err, &v):
		fail(w, v.status, v.message)
	case errors.Is(err, planning.Invalid):
		fail(w, 400, err.Error())
	case errors.Is(err, planning.Conflict):
		fail(w, 409, err.Error())
	default:
		dbError(w, err)
	}
}
func (s server) board(w http.ResponseWriter, r *http.Request) {
	result, err := s.scope().Board(r.Context())
	respondPlan(w, result, err)
}
func (s server) available(w http.ResponseWriter, r *http.Request) {
	var in planning.Command
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		fail(w, 400, "请检查预约信息")
		return
	}
	result, err := s.scope().Available(r.Context(), in)
	respondPlan(w, result, err)
}
func (s server) changePlan(w http.ResponseWriter, r *http.Request) {
	var in planning.Command
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		fail(w, 400, "请检查提交内容")
		return
	}
	id, err := s.scope().Apply(r.Context(), in)
	respondPlan(w, map[string]int{"id": id}, err)
}
