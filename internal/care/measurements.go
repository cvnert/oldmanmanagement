package care

import (
	"anyi/internal/postgres"
	"context"
	"encoding/json"
	"strings"
	"unicode/utf8"
)

func (p *Person) NormalizeTags() bool {
	if p.Tags == nil {
		return true
	}
	seen := map[string]bool{}
	tags := []string{}
	for _, t := range p.Tags {
		t = strings.TrimSpace(t)
		if t == "" || utf8.RuneCountInString(t) > 16 || strings.ContainsAny(t, "\r\n\t") {
			return false
		}
		if !seen[t] {
			seen[t] = true
			tags = append(tags, t)
		}
	}
	p.Tags = tags
	return len(tags) <= 10
}

type Measurement struct {
	Resident                   int
	At, Timing, Note           string
	Systolic, Diastolic, Pulse *int
	Glucose, Weight            *float64
	Visible                    bool
}

func (m Measurement) Validate() string {
	if m.Resident <= 0 || !validDate("2006-01-02T15:04", m.At) {
		return "请检查长者和测量时间，不能晚于当前时间"
	}
	if (m.Systolic == nil) != (m.Diastolic == nil) || (m.Systolic != nil && *m.Systolic <= *m.Diastolic) {
		return "请同时填写收缩压和舒张压，收缩压应大于舒张压"
	}
	if m.Systolic == nil && m.Pulse == nil && m.Glucose == nil && m.Weight == nil {
		return "请至少填写一项测量值"
	}
	for _, v := range []*int{m.Systolic, m.Diastolic, m.Pulse} {
		if v != nil && *v <= 0 {
			return "测量值须大于零"
		}
	}
	for _, v := range []*float64{m.Weight, m.Glucose} {
		if v != nil && *v <= 0 {
			return "测量值须大于零"
		}
	}
	if m.Glucose != nil && m.Timing == "" {
		return "请选择血糖测量时段"
	}
	return ""
}

func SaveMeasurement(ctx context.Context, db postgres.DB, site, author, id int, m Measurement) (int, error) {
	if m.Glucose == nil {
		m.Timing = ""
	}
	args := []any{m.Resident, site, m.At, m.Systolic, m.Diastolic, m.Glucose, m.Timing, m.Pulse, m.Weight, strings.TrimSpace(m.Note), m.Visible}
	query := `INSERT INTO community.measurements(resident,at,systolic,diastolic,glucose,timing,pulse,weight,note,visible,author)
 SELECT id,$3::text::timestamp,$4,$5,$6,$7,$8,$9,$10,$11,$12 FROM community.residents WHERE id=$1 AND site=$2 RETURNING id`
	if id == 0 {
		args = append(args, author)
	} else {
		query = `UPDATE community.measurements SET at=$3::text::timestamp,systolic=$4,diastolic=$5,glucose=$6,timing=$7,pulse=$8,weight=$9,note=$10,visible=$11
 WHERE resident=$1 AND id=$12 AND EXISTS(SELECT FROM community.residents WHERE id=$1 AND site=$2) RETURNING id`
		args = append(args, id)
	}
	var saved int
	err := db.QueryRow(ctx, query, args...).Scan(&saved)
	return saved, err
}

func Measurements(ctx context.Context, db postgres.DB, site, resident int) (json.RawMessage, error) {
	var data json.RawMessage
	err := db.QueryRow(ctx, `SELECT COALESCE((SELECT json_agg(m ORDER BY at DESC,id DESC) FROM (
 SELECT h.id,h.at,h.systolic,h.diastolic,h.glucose,h.timing,h.pulse,h.weight,h.note,h.visible,a.name AS author
 FROM community.measurements h JOIN community.accounts a ON h.author=a.id WHERE h.resident=p.id) m),'[]')
 FROM community.residents p WHERE p.site=$1 AND p.id=$2`, site, resident).Scan(&data)
	return data, err
}
