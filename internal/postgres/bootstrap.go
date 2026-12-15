package postgres

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"anyi/internal/identity"
)

// Only initialize accounts in an empty installation. Restarts never overwrite grants.
func bootstrap(ctx context.Context, tx pgx.Tx, demo bool, password string) error {
	if _, err := tx.Exec(ctx, "LOCK TABLE community.accounts IN SHARE ROW EXCLUSIVE MODE"); err != nil {
		return err
	}
	var exists bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM community.accounts)").Scan(&exists); err != nil || exists {
		return err
	}
	if password == "" {
		return errors.New("首次启动请设置 ADMIN_PASSWORD")
	}
	create := func(login, name string, root bool) error {
		hash, err := identity.HashPassword(password)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "INSERT INTO community.accounts(username,name,password_hash,root) VALUES($1,$2,$3,$4)", login, name, hash, root)
		return err
	}
	if err := create("admin", "平台管理员", true); err != nil {
		return err
	}
	if !demo {
		return nil
	}
	if err := create("manager", "陈主任", false); err != nil {
		return err
	}
	if err := create("staff", "林社工", false); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `INSERT INTO community.sites(name) VALUES('阳光社区'),('幸福社区') ON CONFLICT DO NOTHING;
 INSERT INTO community.memberships(account,site,role)
 SELECT a.id,s.id, CASE WHEN a.username='manager' THEN 'admin' ELSE 'staff' END
 FROM community.accounts a CROSS JOIN community.sites s
 WHERE (a.username='manager' AND s.name='松柏社区') OR (a.username='staff' AND s.name IN ('松柏社区','阳光社区'));
 INSERT INTO community.residents(name,sex,age,area,living,registered,avatar,site)
 SELECT '方月琴','女',72,'阳光新村','独居',current_date-16,3,id FROM community.sites WHERE name='阳光社区';`)
	return err
}
