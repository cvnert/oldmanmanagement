package httpapi

import (
	"encoding/json"
	"net/http"
	"strconv"

	"anyi/internal/care"
)

func (s server) data(w http.ResponseWriter, r *http.Request) {
	result, err := care.Load(r.Context(), s.db, s.user.Site)
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, result)
}

func (s server) person(w http.ResponseWriter, r *http.Request) {
	var p care.Person
	if json.NewDecoder(r.Body).Decode(&p) != nil || !p.Valid() {
		fail(w, 400, "请检查长者信息，建档日期不能晚于今天")
		return
	}
	id, err := targetID(r)
	if err != nil {
		fail(w, 400, "无效编号")
		return
	}
	if !p.NormalizeTags() {
		fail(w, 400, "最多添加10个标签，每个标签为1至16字")
		return
	}
	id, err = care.SavePerson(r.Context(), s.db, s.user.Site, id, p)
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, map[string]int{"id": id})
}

func (s server) entry(w http.ResponseWriter, r *http.Request) {
	var e care.Entry
	if json.NewDecoder(r.Body).Decode(&e) != nil || !e.Valid() {
		fail(w, 400, "请检查记录内容，记录时间不能晚于当前时间")
		return
	}
	id, err := targetID(r)
	if err != nil {
		fail(w, 400, "无效编号")
		return
	}
	if err := care.SaveEntry(r.Context(), s.db, s.user.Site, s.user.ID, id, e); err != nil {
		dbError(w, err)
		return
	}
	send(w, map[string]int{"id": e.Resident})
}

func targetID(r *http.Request) (int, error) {
	if r.Method == http.MethodPost {
		return 0, nil
	}
	id, err := strconv.Atoi(r.PathValue("id"))
	if id <= 0 {
		return 0, strconv.ErrRange
	}
	return id, err
}
