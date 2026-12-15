package main

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"errors"
	"github.com/xuri/excelize/v2"
	"io"
	"net/http"
	"strings"
	"unicode"
	"unicode/utf8"
)

const maxImportRows = 1000

var rowLimit = errors.New("每次最多导入 1000 行，请拆分名单")

type siteRow struct {
	Line  int    `json:"line"`
	Name  string `json:"name"`
	Issue string `json:"issue"`
}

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

func siteNameIssue(name string) string {
	switch {
	case name == "":
		return "名称为空"
	case utf8.RuneCountInString(name) > 48:
		return "超过 48 个字符"
	case strings.IndexFunc(name, unicode.IsControl) >= 0:
		return "含控制字符"
	case strings.HasPrefix(name, "="):
		return "请填写名称而非公式"
	}
	return ""
}

// Preserve worksheet row numbers so the user can locate invalid cells.
func readImportRows(format string, content []byte, add func(int, []string) error) error {
	if len(content) == 0 || len(content) > 2<<20 {
		return errors.New("文件为空或超过 2 MB")
	}
	switch format {
	case "xlsx":
		f, err := excelize.OpenReader(bytes.NewReader(content), excelize.Options{UnzipSizeLimit: 24 << 20, UnzipXMLSizeLimit: 4 << 20})
		if err != nil {
			return errors.New("无法解析 Excel，请使用未加密的 .xlsx 模板")
		}
		defer f.Close()
		sheets := f.GetSheetList()
		if len(sheets) == 0 {
			return errors.New("未找到工作表")
		}
		rows, err := f.Rows(sheets[0])
		if err != nil {
			return errors.New("无法读取首张工作表")
		}
		defer rows.Close()
		for line := 1; rows.Next(); line++ {
			if line > maxImportRows+1 {
				return rowLimit
			}
			cells, err := rows.Columns()
			if err != nil {
				return errors.New("无法读取单元格")
			}
			if err = add(line, cells); err != nil {
				return err
			}
		}
		if rows.Error() != nil {
			return errors.New("工作表内容不完整")
		}
	case "csv", "text":
		if !utf8.Valid(content) {
			return errors.New("请使用 UTF-8 编码的 CSV 文件")
		}
		text := strings.TrimPrefix(string(content), "\ufeff")
		if format == "text" {
			for i, line := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
				if line == "" {
					continue
				}
				if err := add(i+1, strings.Split(line, "\t")); err != nil {
					return err
				}
			}
		} else {
			reader := csv.NewReader(strings.NewReader(text))
			reader.FieldsPerRecord = -1
			for {
				cells, err := reader.Read()
				if err == io.EOF {
					break
				}
				if err != nil {
					return errors.New("CSV 格式错误，请检查引号和分隔符")
				}
				line, _ := reader.FieldPos(0)
				if err = add(line, cells); err != nil {
					return err
				}
			}
		}
	default:
		return errors.New("请选择 .xlsx 或 .csv 文件")
	}
	return nil
}
func readSites(format string, content []byte) ([]siteRow, error) {
	var result []siteRow
	add := func(line int, cells []string) error {
		if len(cells) == 0 {
			return nil
		}
		name := strings.TrimSpace(cells[0])
		issue := siteNameIssue(name)
		for _, other := range cells[1:] {
			if strings.TrimSpace(other) != "" {
				issue = "请仅填写一列社区名称"
				break
			}
		}
		if len(result) == 0 && name == "社区名称" && issue == "" {
			return nil
		}
		if len(result) >= maxImportRows {
			return rowLimit
		}
		result = append(result, siteRow{line, name, issue})
		return nil
	}
	if err := readImportRows(format, content, add); err != nil {
		return nil, err
	}
	if len(result) == 0 {
		return nil, errors.New("没有找到社区名称，请从第一列填写名单")
	}
	return result, nil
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
	rows, err := readSites(in.Format, in.File)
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
	if json.NewDecoder(r.Body).Decode(&in) != nil || len(in.Names) == 0 || len(in.Names) > maxImportRows {
		fail(w, 400, "请提交 1 至 1000 个社区名称")
		return
	}
	for i, name := range in.Names {
		name = strings.TrimSpace(name)
		if issue := siteNameIssue(name); issue != "" {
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
