package importer

import (
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/xuri/excelize/v2"

	"anyi/internal/care"
)

var peopleColumns = []string{"姓名", "性别", "年龄", "所属小区", "建档日期", "居住情况", "紧急联系人", "联系电话"}
var livingOptions = []string{"未登记", "独居", "与配偶同住", "与子女同住", "其他"}

func SetupPeopleSheet(f *excelize.File) error {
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

type PersonRow struct {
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

func (p *PersonRow) Validate() string {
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
		p.Registered = time.Now().In(care.Beijing).Format(time.DateOnly)
	}
	day, err := time.ParseInLocation("2006-1-2", strings.ReplaceAll(p.Registered, "/", "-"), care.Beijing)
	if err != nil || day.Year() < 1 || day.After(time.Now()) {
		return "建档日期无效或晚于今天"
	}
	p.Registered = day.Format(time.DateOnly)
	return ""
}

func ReadPeople(format string, content []byte) ([]PersonRow, error) {
	var result []PersonRow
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
		if len(result) >= MaxImportRows {
			return rowLimit
		}
		p := PersonRow{Line: line}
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
			p.Issue = p.Validate()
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
