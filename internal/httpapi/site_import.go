package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/xuri/excelize/v2"

	"anyi/internal/importer"
)

func (s server) siteTemplate(w http.ResponseWriter, r *http.Request) {
	f := excelize.NewFile()
	defer f.Close()
	const sheet = "社区名单"
	if err := f.SetSheetName("Sheet1", sheet); err != nil {
		fail(w, 500, "模板生成失败")
		return
	}
	style, err := f.NewStyle(&excelize.Style{
		Font:      &excelize.Font{Bold: true, Color: "FFFFFF", Size: 12},
		Fill:      excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"008571"}},
		Alignment: &excelize.Alignment{Horizontal: "center", Vertical: "center"},
	})
	if err != nil || f.SetCellStr(sheet, "A1", "社区名称") != nil || f.SetCellStyle(sheet, "A1", "A1", style) != nil || f.SetColWidth(sheet, "A", "A", 42) != nil || f.SetRowHeight(sheet, 1, 30) != nil {
		fail(w, 500, "模板生成失败")
		return
	}
	buf, err := f.WriteToBuffer()
	if err != nil {
		fail(w, 500, "模板生成失败")
		return
	}
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", "attachment; filename=communities.xlsx")
	_, _ = buf.WriteTo(w)
}

func (s server) previewSites(w http.ResponseWriter, r *http.Request) {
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
	rows, err := importer.ReadSites(in.Format, in.File)
	if err != nil {
		fail(w, 400, err.Error())
		return
	}
	names := []string{}
	for _, row := range rows {
		if row.Issue == "" {
			names = append(names, row.Name)
		}
	}
	var existing []string
	err = s.db.QueryRow(r.Context(), "SELECT ARRAY(SELECT name FROM community.sites WHERE name=ANY($1::text[]))", names).Scan(&existing)
	if err != nil {
		dbError(w, err)
		return
	}
	seen := map[string]string{}
	for _, name := range existing {
		seen[name] = "社区已存在"
	}
	for i, row := range rows {
		if row.Issue != "" {
			continue
		}
		if reason := seen[row.Name]; reason != "" {
			rows[i].Issue = reason
			continue
		}
		seen[row.Name] = "名单内重复"
	}
	send(w, rows)
}

func (s server) importSites(w http.ResponseWriter, r *http.Request) {
	var in struct{ Names []string }
	if json.NewDecoder(r.Body).Decode(&in) != nil || len(in.Names) == 0 || len(in.Names) > importer.MaxImportRows {
		fail(w, 400, "请提交 1 至 1000 个社区名称")
		return
	}
	for i, name := range in.Names {
		name = strings.TrimSpace(name)
		if issue := importer.SiteNameIssue(name); issue != "" {
			fail(w, 400, issue)
			return
		}
		in.Names[i] = name
	}
	// Recheck uniqueness at commit time, including concurrent imports.
	tag, err := s.db.Exec(r.Context(), `INSERT INTO community.sites(name)
 SELECT unnest($1::text[]) ON CONFLICT(name) DO NOTHING`, in.Names)
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, map[string]int{"added": int(tag.RowsAffected()), "skipped": len(in.Names) - int(tag.RowsAffected())})
}
