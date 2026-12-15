package httpapi

import (
	"net/http/httptest"
	"testing"

	"github.com/xuri/excelize/v2"

	"anyi/internal/importer"
)

func TestPeopleTemplate(t *testing.T) {
	out := httptest.NewRecorder()
	server{}.peopleTemplate(out, httptest.NewRequest("GET", "/api/people/template", nil))
	file, err := excelize.OpenReader(out.Body)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	fields := []interface{}{"王阿姨", "女", 72, "春晖园", "2025/2/1", "独居", "王明", "01012345678"}
	if err = file.SetSheetRow("长者档案", "A2", &fields); err != nil {
		t.Fatal(err)
	}
	buf, err := file.WriteToBuffer()
	if err != nil {
		t.Fatal(err)
	}
	rows, err := importer.ReadPeople("xlsx", buf.Bytes())
	if err != nil || len(rows) != 1 || rows[0].Issue != "" || rows[0].Phone != "01012345678" || rows[0].Registered != "2025-02-01" {
		t.Fatalf("%#v %v", rows, err)
	}
}

func TestPeopleFormats(t *testing.T) {
	rows, err := importer.ReadPeople("csv", []byte("姓名,年龄,性别,所属小区\n李华,77,男,桂园\n王强,130,男,春园\n周明,60,男,"))
	if err != nil || len(rows) != 3 || rows[0].Living != "未登记" || rows[0].Issue != "" || rows[1].Issue == "" || rows[2].Issue == "" {
		t.Fatalf("%#v %v", rows, err)
	}
}
