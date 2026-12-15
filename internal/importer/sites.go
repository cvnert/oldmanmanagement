package importer

import (
	"bytes"
	"encoding/csv"
	"errors"
	"io"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/xuri/excelize/v2"
)

const MaxImportRows = 1000

var rowLimit = errors.New("每次最多导入 1000 行，请拆分名单")

type SiteRow struct {
	Line  int    `json:"line"`
	Name  string `json:"name"`
	Issue string `json:"issue"`
}

func SiteNameIssue(name string) string {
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
			if line > MaxImportRows+1 {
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

func ReadSites(format string, content []byte) ([]SiteRow, error) {
	var result []SiteRow
	add := func(line int, cells []string) error {
		if len(cells) == 0 {
			return nil
		}
		name := strings.TrimSpace(cells[0])
		issue := SiteNameIssue(name)
		for _, other := range cells[1:] {
			if strings.TrimSpace(other) != "" {
				issue = "请仅填写一列社区名称"
				break
			}
		}
		if len(result) == 0 && name == "社区名称" && issue == "" {
			return nil
		}
		if len(result) >= MaxImportRows {
			return rowLimit
		}
		result = append(result, SiteRow{line, name, issue})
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
