package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/xuri/excelize/v2"
)

var peopleColumns = []string{"姓名", "性别", "年龄", "所属小区", "建档日期", "居住情况", "紧急联系人", "联系电话"}
var livingOptions = []string{"未登记", "独居", "与配偶同住", "与子女同住", "其他"}

func setupPeopleSheet(f *excelize.File) error {
	const sheet = "长者档案"
	if err := f.SetSheetName("Sheet1", sheet); err != nil {
		return err
	}
	text, err := f.NewStyle(&excelize.Style{NumFmt: 49})
	if err != nil {
		return err
	}
	if err = f.SetColStyle(sheet, "A:H", text); err != nil {
		return err
	}
	for i, title := range peopleColumns {
		col, _ := excelize.ColumnNumberToName(i + 1)
		if err = f.SetCellStr(sheet, col+"1", title); err != nil {
			return err
		}
		if err = f.SetColWidth(sheet, col, col, []float64{18, 12, 12, 26, 20, 22, 25, 23}[i]); err != nil {
			return err
		}
	}
	for region, color := range map[string]string{"A1:D1": "008571", "E1:H1": "536D7E"} {
		style, err := f.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true, Color: "FFFFFF", Size: 12}, Fill: excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{color}}, Alignment: &excelize.Alignment{Horizontal: "center", Vertical: "center"}})
		if err != nil {
			return err
		}
		if err = f.SetCellStyle(sheet, region[:2], region[3:], style); err != nil {
			return err
		}
	}
	for region, values := range map[string][]string{"B2:B1001": {"男", "女"}, "F2:F1001": livingOptions} {
		dv := excelize.NewDataValidation(true)
		dv.Sqref = region
		if err = dv.SetDropList(values); err != nil {
			return err
		}
		if err = f.AddDataValidation(sheet, dv); err != nil {
			return err
		}
	}
	if err = f.SetRowHeight(sheet, 1, 32); err != nil {
		return err
	}
	return f.SetPanes(sheet, &excelize.Panes{Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft"})
}
func (s server) peopleTemplate(w http.ResponseWriter, r *http.Request) {
	f := excelize.NewFile()
	defer f.Close()
	if err := setupPeopleSheet(f); err != nil {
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

type personRow struct {
	Line       int    `json:"line"`
	Name       string `json:"name"`
	Sex        string `json:"sex"`
	Age        string `json:"age"`
	Area       string `json:"area"`
	Registered string `json:"registered"`
	Living     string `json:"living"`
	Contact    string `json:"contact"`
	Phone      string `json:"phone"`
	Issue      string `json:"issue"`
}

func (p *personRow) validate() string {
	for i, v := range []*string{&p.Name, &p.Sex, &p.Age, &p.Area, &p.Registered, &p.Living, &p.Contact, &p.Phone} {
		*v = strings.TrimSpace(*v)
		if i < 4 && *v == "" {
			return "缺少" + peopleColumns[i]
		}
		if strings.IndexFunc(*v, unicode.IsControl) >= 0 || strings.HasPrefix(*v, "=") {
			return peopleColumns[i] + "格式错误"
		}
		if utf8.RuneCountInString(*v) > []int{24, 1, 3, 24, 10, 12, 40, 24}[i] {
			return peopleColumns[i] + "过长"
		}
	}
	if p.Sex != "男" && p.Sex != "女" {
		return "性别请填男或女"
	}
	age, err := strconv.Atoi(p.Age)
	if err != nil || age < 1 || age > 125 {
		return "年龄应为 1–125 的整数"
	}
	p.Age = strconv.Itoa(age)
	if p.Living == "" {
		p.Living = "未登记"
	}
	if !slices.Contains(livingOptions, p.Living) {
		return "居住情况不在选项中"
	}
	if p.Registered == "" {
		p.Registered = time.Now().In(china).Format(time.DateOnly)
	}
	day, err := time.ParseInLocation("2006-1-2", strings.ReplaceAll(p.Registered, "/", "-"), china)
	if err != nil || day.Year() < 1 || day.After(time.Now()) {
		return "建档日期无效或晚于今天"
	}
	p.Registered = day.Format(time.DateOnly)
	return ""
}
func readPeople(format string, content []byte) ([]personRow, error) {
	var result []personRow
	var header []int
	started := false
	err := readImportRows(format, content, func(line int, cells []string) error {
		for i := range cells {
			cells[i] = strings.TrimSpace(cells[i])
		}
		if strings.Join(cells, "") == "" {
			return nil
		}
		if !started {
			started = true
			if slices.Contains(cells, "姓名") {
				for _, title := range cells {
					index := slices.Index(peopleColumns, title)
					if index < 0 || slices.Contains(header, index) {
						return errors.New("表头有未知或重复列，请使用长者档案模板")
					}
					header = append(header, index)
				}
				for i := range 4 {
					if !slices.Contains(header, i) {
						return errors.New("表头缺少" + peopleColumns[i])
					}
				}
				return nil
			}
			for i := range peopleColumns {
				header = append(header, i)
			}
		}
		if len(result) >= maxImportRows {
			return rowLimit
		}
		p := personRow{Line: line}
		fields := []*string{&p.Name, &p.Sex, &p.Age, &p.Area, &p.Registered, &p.Living, &p.Contact, &p.Phone}
		for i, cell := range cells {
			if cell == "" {
				continue
			}
			if i >= len(header) {
				p.Issue = "存在多余列，请核对模板"
				break
			}
			*fields[header[i]] = cell
		}
		if p.Issue == "" {
			p.Issue = p.validate()
		}
		result = append(result, p)
		return nil
	})
	if err != nil {
		return nil, err
	}
	if len(result) == 0 {
		return nil, errors.New("请在模板表头下填写长者档案")
	}
	return result, nil
}

// Compare only against the selected site. Never merge records or overwrite existing data.
func (s server) markDuplicates(r *http.Request, rows []personRow) error {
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
	rows, err := readPeople(in.Format, in.File)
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
		Rows []personRow
		Site int
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil || len(in.Rows) == 0 || len(in.Rows) > maxImportRows {
		fail(w, 400, "请提交 1 至 1000 行档案")
		return
	}
	if in.Site != s.user.Site {
		fail(w, 409, "目标社区已变化，请重新预览")
		return
	}
	for i := range in.Rows {
		if issue := in.Rows[i].validate(); issue != "" {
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
	valid := make([]personRow, 0, len(in.Rows))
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
