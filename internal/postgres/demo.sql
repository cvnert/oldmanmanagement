DO $$
DECLARE
  elder int;
  day0 date := (now() at time zone 'Asia/Shanghai')::date;
BEGIN
  LOCK TABLE community.residents IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS(SELECT 1 FROM community.residents) THEN RETURN; END IF;
  INSERT INTO community.residents(name,sex,age,area,living,registered,avatar,site)
  SELECT *, (SELECT min(id) FROM community.sites) FROM (VALUES
    ('张建国','男',78,'松柏花园','与配偶同住',day0-186,0),
    ('李秀兰','女',82,'锦绣家园','与子女同住',day0-115,1),
    ('王德明','男',76,'阳光里','独居',day0-122,2),
    ('陈淑芬','女',80,'松柏花园','与配偶同住',day0-135,3),
    ('刘志远','男',85,'长青苑','与子女同住',day0-40,4),
    ('周桂英','女',73,'锦绣家园','独居',day0-120,5),
    ('赵国华','男',81,'春晖园','与配偶同住',day0-96,6),
    ('孙美华','女',79,'阳光里','其他',day0-29,7),
    ('黄文清','男',83,'松柏花园','与配偶同住',day0-204,8),
    ('吴芳','女',77,'长青苑','与子女同住',day0-112,9),
    ('徐建平','男',74,'春晖园','其他',day0-42,10),
    ('林玉珍','女',86,'松柏花园','与子女同住',day0-125,11)) AS people;
  UPDATE community.residents SET contact='张晓明（儿子）', phone='138 0000 0126' WHERE avatar=0 RETURNING id INTO elder;
  IF (now() at time zone 'Asia/Shanghai')::time < time '14:30' THEN day0:=day0-1; END IF;
  INSERT INTO community.entries(resident,kind,title,body,author,at,visible) VALUES
    (elder,'治疗','社区康复训练','完成下肢肌力训练及辅助步行训练，共 30 分钟。长者配合良好，训练后无明显不适。','王治疗师',day0+time '14:30',true),
    (elder,'评定','日常生活能力评定','Barthel 指数评分 65 分，较上次提高 5 分，进食和床椅转移能力有所改善。','陈康复师',day0+time '10:00',true),
    (elder,'走访','上门走访','长者精神状态良好，夜间睡眠平稳，自述右膝疼痛较前缓解，食欲正常。','林社工',day0-1+time '09:15',false),
    (elder,'治疗','膝关节活动训练','完成 20 分钟关节活动训练，长者反馈活动时较为轻松。','王治疗师',day0-2+time '15:20',true),
    (elder,'问诊','社区健康问诊','长者反馈上下楼时右膝偶有不适，已记录近期活动和睡眠情况。','李医生',day0-3+time '10:20',true);
  INSERT INTO community.entries(resident,kind,title,body,author,at,visible)
    SELECT id,'走访','电话随访','精神状态良好，早餐进食正常，暂未反馈新的不适。','林社工',day0-avatar%3+time '08:30',true FROM community.residents WHERE avatar>0;
END $$;
