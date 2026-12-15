package httpapi

import (
	"bytes"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"

	"anyi/internal/importer"
)

func TestCommunityTemplate(t *testing.T) {
	out := httptest.NewRecorder()
	server{}.siteTemplate(out, httptest.NewRequest("GET", "/api/sites/template", nil))
	file, err := excelize.OpenReader(bytes.NewReader(out.Body.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	sheet := file.GetSheetList()[0]
	header, err := file.GetCellValue(sheet, "A1")
	if err != nil || header != "社区名称" {
		t.Fatalf("missing header %q %v", header, err)
	}
	for cell, name := range map[string]string{"A2": " 青山社区 ", "A4": "松林社区", "B4": "多余内容", "A5": strings.Repeat("长", 49)} {
		if err = file.SetCellStr(sheet, cell, name); err != nil {
			t.Fatal(err)
		}
	}
	buf, err := file.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}
	rows, err := importer.ReadSites("xlsx", buf.Bytes())
	if err != nil || len(rows) != 3 || rows[0].Name != "青山社区" || rows[1].Line != 4 || rows[1].Issue == "" || rows[2].Issue == "" {
		t.Fatalf("unexpected Excel preview %#v: %v", rows, err)
	}
}

func TestImportFormats(t *testing.T) {
	rows, err := importer.ReadSites("csv", []byte("\ufeff社区名称\r\n小河社区\r\n西山社区\r\n"))
	if err != nil || len(rows) != 2 || rows[1].Name != "西山社区" {
		t.Fatalf("CSV %#v %v", rows, err)
	}
	for format, input := range map[string]string{"text": strings.Repeat("社区\n", 1001), "xlsx": "broken", "csv": "社区名称\n"} {
		if _, err = importer.ReadSites(format, []byte(input)); err == nil {
			t.Fatalf("invalid %s was accepted", format)
		}
	}
}
