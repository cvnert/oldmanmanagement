package family

import (
	"context"
	"crypto/rand"
	"encoding/json"

	"anyi/internal/postgres"
)

func Revoke(ctx context.Context, db postgres.DB, site, id int) (bool, error) {
	tag, err := db.Exec(ctx, "UPDATE community.residents SET token=NULL WHERE id=$1 AND site=$2", id, site)
	if err == nil && tag.RowsAffected() > 0 {
		_, err = db.Exec(ctx, "DELETE FROM community.devices WHERE resident=$1", id)
	}
	return tag.RowsAffected() > 0, err
}

func Issue(ctx context.Context, db postgres.DB, site, id int) (string, error) {
	var token string
	err := db.QueryRow(ctx, "UPDATE community.residents SET token=coalesce(token,$1) WHERE id=$2 AND site=$3 RETURNING token", rand.Text(), id, site).Scan(&token)
	return token, err
}

// View returns only explicitly shared fields and visible entries.
func View(ctx context.Context, db postgres.DB, token string) (json.RawMessage, error) {
	var result json.RawMessage
	err := db.QueryRow(ctx, `
    SELECT json_build_object(
      'community',(SELECT name FROM community.sites WHERE id=p.site),
      'person',json_build_object('name',p.name,'age',p.age,'sex',p.sex,'avatar',p.avatar,
          'area',p.area,'living',p.living,'registered',p.registered,'contact',p.contact,'phone',p.phone),
      'measurements',coalesce((SELECT json_agg(to_jsonb(h)-'id' ORDER BY h.at DESC,h.id DESC) FROM
          (SELECT id,at,systolic,diastolic,glucose,timing,pulse,weight,note FROM community.measurements
           WHERE resident=p.id AND visible) h),'[]'),
      'entries',coalesce((SELECT json_agg(json_build_object('kind',kind,'title',title,'body',body,'author',author,
          'at',to_char(at,'YYYY-MM-DD"T"HH24:MI')) ORDER BY at DESC,id DESC)
        FROM community.entries WHERE resident=p.id AND visible),'[]'))
    FROM community.residents p WHERE token=$1`, token).Scan(&result)
	return result, err
}
