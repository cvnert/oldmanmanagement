package care

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/jackc/pgx/v5"

	"anyi/internal/postgres"
)

func Load(ctx context.Context, db postgres.DB, site int) (json.RawMessage, error) {
	var result json.RawMessage
	err := db.QueryRow(ctx, `
    SELECT json_build_object(
      'people',coalesce((SELECT json_agg(p ORDER BY id) FROM
        (SELECT id,name,sex,age,area,living,registered,contact,phone,birthday,avatar,tags FROM community.residents WHERE site=$1) p),'[]'),
      'entries',coalesce((SELECT json_agg(e ORDER BY at DESC,id DESC) FROM
        (SELECT id,resident,kind,title,body,author,to_char(at,'YYYY-MM-DD"T"HH24:MI') AS at,visible FROM community.entries WHERE resident IN (SELECT id FROM community.residents WHERE site=$1)) e),'[]'))`, site).Scan(&result)
	return result, err
}

func SavePerson(ctx context.Context, db postgres.DB, site, id int, p Person) (int, error) {
	args := []any{strings.TrimSpace(p.Name), p.Sex, p.Age, strings.TrimSpace(p.Area), p.Living, p.Registered, p.Contact, p.Phone, site, p.Birthday, p.Tags}
	sql := "INSERT INTO community.residents(name,sex,age,area,living,registered,contact,phone,site,birthday,tags) VALUES($1,$2,$3,$4,$5,$6::text::date,$7,$8,$9,nullif($10,'')::date,coalesce($11::text[],'{}')) RETURNING id"
	if id != 0 {
		sql = "UPDATE community.residents SET name=$1,sex=$2,age=$3,area=$4,living=$5,registered=$6::text::date,contact=$7,phone=$8,birthday=nullif($10,'')::date,tags=coalesce($11::text[],tags) WHERE site=$9 AND id=$12 RETURNING id"
		args = append(args, id)
	}
	var saved int
	err := db.QueryRow(ctx, sql, args...).Scan(&saved)
	return saved, err
}

func SaveEntry(ctx context.Context, db postgres.DB, site, author, id int, e Entry) error {
	args := []any{e.Resident, e.Kind, e.Title, e.Body, author, e.At, e.Visible, site}
	sql := "INSERT INTO community.entries(resident,kind,title,body,creator,author,at,visible) SELECT $1,$2,$3,$4,a.id,a.name,$6::text::timestamp,$7 FROM community.accounts a WHERE a.id=$5 AND EXISTS(SELECT FROM community.residents WHERE id=$1 AND site=$8)"
	if id != 0 {
		sql = "UPDATE community.entries SET kind=$2,title=$3,body=$4,at=$6::text::timestamp,visible=$7 WHERE resident=$1 AND id=$5 AND EXISTS(SELECT FROM community.residents WHERE id=$1 AND site=$8)"
		args[4] = id
	}
	tag, err := db.Exec(ctx, sql, args...)
	if err == nil && tag.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	return err
}
