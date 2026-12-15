package httpapi

import (
	"encoding/json"
	"net/http"

	"github.com/xuri/excelize/v2"

	"anyi/internal/importer"
)

func (s server) peopleTemplate(w http.ResponseWriter, r *http.Request) {
	f := excelize.NewFile()
	defer f.Close()
	if err := importer.SetupPeopleSheet(f); err != nil {
		fail(w, 500, "模板生成失败")
		return
	}
	buf, err := f.WriteToBuffer()
	if err != nil {
		fail(w, 500, "模板生成失败")
		return
	}
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", "attachment; filename=residents.xlsx")
	_, _ = buf.WriteTo(w)
}

// Compare only against the selected site. Never merge records or overwrite existing data.
func (s server) markDuplicates(r *http.Request, rows []importer.PersonRow) error {
	names := []string{}
	for _, p := range rows {
		if p.Issue == "" {
			names = append(names, p.Name)
		}
	}
	var existing [][]string
	err := s.db.QueryRow(r.Context(), `SELECT ARRAY(SELECT ARRAY[name::text,sex,age::text,area::text]
 FROM community.residents WHERE site=$1 AND name=ANY($2::text[]))`, s.user.Site, names).Scan(&existing)
	if err != nil {
		return err
	}
	seen := map[[4]string]string{}
	for _, x := range existing {
		seen[[4]string(x)] = "本社区疑似已有档案"
	}
	for i, p := range rows {
		if p.Issue != "" {
			continue
		}
		k := [4]string{p.Name, p.Sex, p.Age, p.Area}
		if reason := seen[k]; reason != "" {
			rows[i].Issue = reason
			continue
		}
		seen[k] = "名单内疑似重复"
	}
	return nil
}

func (s server) previewPeople(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Format, Text string
		File         []byte
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		fail(w, 400, "请检查文件格式或大小")
		return
	}
	if in.Format == "text" {
		in.File = []byte(in.Text)
	}
	rows, err := importer.ReadPeople(in.Format, in.File)
	if err != nil {
		fail(w, 400, err.Error())
		return
	}
	if err = s.markDuplicates(r, rows); err != nil {
		dbError(w, err)
		return
	}
	send(w, rows)
}

func (s server) importPeople(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Rows []importer.PersonRow
		Site int
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil || len(in.Rows) == 0 || len(in.Rows) > importer.MaxImportRows {
		fail(w, 400, "请提交 1 至 1000 行档案")
		return
	}
	if in.Site != s.user.Site {
		fail(w, 409, "目标社区已变化，请重新预览")
		return
	}
	for i := range in.Rows {
		if issue := in.Rows[i].Validate(); issue != "" {
			fail(w, 400, issue)
			return
		}
		in.Rows[i].Issue = ""
	}
	// This handler runs inside protect's transaction. Serialize simultaneous imports per site.
	if _, err := s.db.Exec(r.Context(), "SELECT pg_advisory_xact_lock(73851,$1)", s.user.Site); err != nil {
		dbError(w, err)
		return
	}
	if err := s.markDuplicates(r, in.Rows); err != nil {
		dbError(w, err)
		return
	}
	valid := make([]importer.PersonRow, 0, len(in.Rows))
	for _, p := range in.Rows {
		if p.Issue == "" {
			valid = append(valid, p)
		}
	}
	var added, first int
	err := s.db.QueryRow(r.Context(), `WITH inserted AS (
 INSERT INTO community.residents(site,name,sex,age,area,registered,living,contact,phone)
 SELECT $1,name,sex,age,area,registered,living,contact,phone FROM jsonb_to_recordset($2::jsonb)
 AS person(name text,sex text,age integer,area text,registered date,living text,contact text,phone text)
 RETURNING id)
 SELECT count(*),coalesce(min(id),0) FROM inserted`, s.user.Site, valid).Scan(&added, &first)
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, map[string]int{"added": added, "skipped": len(in.Rows) - added, "first": first})
}
