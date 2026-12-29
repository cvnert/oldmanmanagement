import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  App,
  Button,
  Checkbox,
  Empty,
  Form,
  Input,
  Modal,
  Progress,
  Select,
  Space,
  Spin,
  Tag,
} from "antd";
import { Play, Plus, Video } from "lucide-react";
import { api } from "../shared/api";
import "./videos.css";

const states = {
  uploading: "上传中",
  processing: "处理中",
  ready: "可播放",
  failed: "处理失败",
  deleting: "删除中",
};
const day = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
export default function Videos({ person, token, onLock }) {
  const family = !!token;
  const [data, setData] = useState();
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [sharing, setSharing] = useState();
  const [playing, setPlaying] = useState();
  const [busy, setBusy] = useState(false);
  const { message, modal } = App.useApp();
  const life = useRef(0);
  const request = (mode, extra = {}) =>
    family
      ? api("family", "POST", { token, mode, ...extra })
      : mode === "videos"
        ? api(`videos?resident=${person.id}&before=${extra.before || 0}`)
        : api(`videos/${extra.videoID}/playback`, "POST", {});
  function failure(e) {
    setError(e.message);
    if (family && [401, 403, 404].includes(e.status)) {
      setData(null);
      setPlaying(null);
      onLock?.(e);
    }
  }
  async function load(more = false) {
    const epoch = ++life.current;
    try {
      const next = await request("videos", { before: more ? data?.next : 0 });
      if (life.current !== epoch) return;
      setData((old) => ({
        ...next,
        items: more ? [...(old?.items || []), ...next.items] : next.items,
      }));
      setError("");
    } catch (e) {
      if (life.current === epoch) failure(e);
    }
  }
  useEffect(() => {
    life.current++;
    load();
    return () => {
      life.current++;
    };
  }, []);
  useEffect(() => {
    if (
      !data?.items.some((v) =>
        ["uploading", "processing", "deleting"].includes(v.state),
      )
    )
      return;
    const id = setInterval(() => load(), 10000);
    return () => clearInterval(id);
  }, [data]);
  async function change(path, method, body) {
    setBusy(true);
    try {
      await api(path, method, body);
      await load();
      return true;
    } catch (e) {
      message.error(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel care-videos">
      <div className="between">
        <h2>
          <Video size={19} /> 长者风采
        </h2>
        <Space>
          <Button type="text" onClick={() => load()}>
            刷新
          </Button>
          {!family && (
            <Button
              type="primary"
              icon={<Plus size={16} />}
              disabled={!data?.enabled}
              onClick={() => setAdding(true)}
            >
              上传视频
            </Button>
          )}
        </Space>
      </div>
      <p className="video-hint">
        {family
          ? "记录长者的活动与日常，分享每一份好状态。"
          : "上传八段锦、社区活动或生活记录，确认后向对应家属开放。"}
      </p>
      {error && <Alert type="error" title={error} showIcon />}
      {!family && data && !data.enabled && (
        <Alert type="info" title="视频服务尚未配置，配置完成后即可上传和播放" />
      )}
      {!data && !error && <Spin />}
      {data?.items.length === 0 && (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            family
              ? "工作人员开放视频后，会显示在这里"
              : "还没有视频，上传一段长者的活动记录吧"
          }
        />
      )}
      <div className="care-video-grid">
        {data?.items.map((v) => (
          <article className="care-video-card" key={v.id}>
            <button
              className="care-video-cover"
              disabled={v.state !== "ready" || !data.enabled}
              onClick={() => setPlaying(v)}
              aria-label={`播放${v.title}`}
            >
              {v.cover && <img src={v.cover} alt="" />}
              <span>
                <Play size={25} fill="currentColor" />
              </span>
              <small>
                {v.state === "ready"
                  ? `${Math.floor(v.duration / 60)}:${String(Math.floor(v.duration % 60)).padStart(2, "0")}`
                  : states[v.state]}
              </small>
            </button>
            <div className="care-video-body">
              <div className="between">
                <Tag>{v.category}</Tag>
                {!family && (
                  <Tag
                    color={
                      v.state === "ready"
                        ? "green"
                        : v.state === "failed"
                          ? "red"
                          : "default"
                    }
                  >
                    {states[v.state]}
                  </Tag>
                )}
              </div>
              <h3>{v.title}</h3>
              <p className="video-hint">{v.recorded}</p>
              {v.description && (
                <p className="video-description">{v.description}</p>
              )}
              {!family && (
                <>
                  <p className="video-hint">
                    {v.residents.filter((x) => x.visible).length
                      ? "已向 " +
                        v.residents
                          .filter((x) => x.visible)
                          .map((x) => x.name)
                          .join("、") +
                        " 的家属开放"
                      : "仅工作人员可见"}
                  </p>
                  {v.error && (
                    <Alert
                      type={v.state === "failed" ? "warning" : "info"}
                      title={v.error}
                    />
                  )}
                  <Space wrap>
                    <Button
                      size="small"
                      disabled={v.state !== "ready"}
                      onClick={() => setSharing(v)}
                    >
                      {v.residents.length === 1
                        ? v.residents[0].visible
                          ? "撤回共享"
                          : "向家属开放"
                        : "开放范围"}
                    </Button>
                    {v.retry && (
                      <Button
                        size="small"
                        loading={busy}
                        onClick={() =>
                          change(`videos/${v.id}/retry`, "POST", {})
                        }
                      >
                        重试处理
                      </Button>
                    )}
                    <Button
                      size="small"
                      danger
                      disabled={v.state === "deleting"}
                      onClick={() =>
                        modal.confirm({
                          title: "删除这段视频？",
                          content:
                            "删除后将停止共享，并清理云端视频和封面。此操作无法恢复。",
                          okText: "删除",
                          cancelText: "取消",
                          okButtonProps: { danger: true },
                          onOk: async () => {
                            if (!(await change(`videos/${v.id}`, "DELETE", {})))
                              throw new Error("删除未完成");
                          },
                        })
                      }
                    >
                      删除
                    </Button>
                  </Space>
                </>
              )}
            </div>
          </article>
        ))}
      </div>
      {!!data?.next && (
        <Button block onClick={() => load(true)}>
          加载更多
        </Button>
      )}
      {adding && (
        <UploadVideo
          person={person}
          limits={data}
          close={() => {
            setAdding(false);
            load();
          }}
        />
      )}
      {sharing && (
        <Sharing
          video={sharing}
          busy={busy}
          close={() => setSharing(null)}
          save={async (residents) => {
            if (
              await change(`videos/${sharing.id}/visibility`, "PUT", {
                residents,
                confirmed: true,
              })
            ) {
              setSharing(null);
              message.success(
                residents.length ? "已更新开放范围" : "已撤回共享",
              );
            }
          }}
        />
      )}
      {playing && (
        <Player
          video={playing}
          getPlayback={() => request("videoPlayback", { videoID: playing.id })}
          close={() => setPlaying(null)}
        />
      )}
    </section>
  );
}

function Sharing({ video, busy, save, close }) {
  const single = video.residents.length === 1 ? video.residents[0] : null;
  const [ids, setIds] = useState(
    single
      ? single.visible
        ? []
        : [single.id]
      : video.residents.filter((r) => r.visible).map((r) => r.id),
  );
  const [confirmed, confirm] = useState(false);
  return (
    <Modal
      open
      title={single?.visible ? "撤回共享" : "向家属开放"}
      onCancel={close}
      onOk={() => save(ids)}
      confirmLoading={busy}
      okText={ids.length ? "确认开放" : "撤回共享"}
      cancelText="取消"
      okButtonProps={{ disabled: ids.length > 0 && !confirmed }}
    >
      {single ? (
        <p>
          《{video.title}》
          {single.visible
            ? "撤回后，已绑定设备将无法再次获取播放权限。"
            : "开放后，" +
              single.name +
              " 的所有有效绑定设备均可观看，无需重新扫码。"}
        </p>
      ) : (
        <>
          <p>只有选中长者的有效绑定设备可以观看。</p>
          <Checkbox.Group
            value={ids}
            onChange={setIds}
            options={video.residents.map((r) => ({
              label: r.name,
              value: r.id,
            }))}
          />
          <p className="video-hint">
            集体视频会显示完整画面，请核对所有出镜者的共享意愿。
          </p>
        </>
      )}
      {!!ids.length && (
        <Checkbox
          checked={confirmed}
          onChange={(e) => confirm(e.target.checked)}
        >
          我已预览视频，并确认可以向所选家属展示出镜内容
        </Checkbox>
      )}
    </Modal>
  );
}

function UploadVideo({ person, limits, close }) {
  const [form] = Form.useForm();
  const [file, setFile] = useState();
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const job = useRef({ cancelled: false });
  useEffect(
    () => () => {
      job.current.cancelled = true;
      job.current.cos?.cancelTask(job.current.task);
    },
    [],
  );
  async function abort() {
    job.current.cancelled = true;
    job.current.cos?.cancelTask(job.current.task);
    if (job.current.id)
      await api(`videos/${job.current.id}`, "DELETE", {}).catch(() => {});
    close();
  }
  async function upload(values) {
    if (!file) {
      setError("请选择视频文件");
      return;
    }
    if (file.size > limits.maxBytes) {
      setError("视频超过大小限制，请剪辑或压缩后上传");
      return;
    }
    setBusy(true);
    setError("");
    job.current.cancelled = false;
    try {
      // A failed browser upload can be restarted using the same, unexpired grant.
      let ticket = job.current.ticket;
      if (!ticket || ticket.upload.expires <= Date.now() / 1000 + 60) {
        ticket = await api("videos", "POST", {
          ...values,
          residents: [person.id],
          filename: file.name,
          size: file.size,
        });
        job.current.id = ticket.id;
        job.current.ticket = ticket;
      }
      if (job.current.cancelled) {
        await api(`videos/${ticket.id}`, "DELETE", {});
        return;
      }
      const { default: COS } = await import("cos-js-sdk-v5");
      const u = ticket.upload;
      const cos = new COS({
        Protocol: "https:",
        AutoSwitchHost: false,
        ...(u.domain ? { Domain: u.domain } : {}),
        getAuthorization: (_, callback) =>
          callback({
            TmpSecretId: u.secretId,
            TmpSecretKey: u.secretKey,
            SecurityToken: u.token,
            StartTime: u.start,
            ExpiredTime: u.expires,
          }),
      });
      job.current.cos = cos;
      await new Promise((resolve, reject) =>
        cos.uploadFile(
          {
            Bucket: u.bucket,
            Region: u.region,
            Key: u.key,
            Body: file,
            ...(u.uploadId
              ? {
                  UploadData: {
                    UploadId: u.uploadId,
                    PartList: Array.from(
                      { length: Math.ceil(file.size / (5 * 1024 * 1024)) },
                      (_, i) => ({
                        PartNumber: i + 1,
                        Uploaded: false,
                        ETag: null,
                      }),
                    ),
                  },
                }
              : {}),
            SliceSize: 5 * 1024 * 1024,
            onTaskReady: (task) => {
              job.current.task = task;
              if (job.current.cancelled) cos.cancelTask(task);
            },
            onProgress: (info) => {
              if (!job.current.cancelled)
                setProgress(Math.round(info.percent * 100));
            },
          },
          (err) =>
            err ? reject(new Error("视频上传中断，请重试")) : resolve(),
        ),
      );
      if (job.current.cancelled) return;
      await api(`videos/${ticket.id}/complete`, "POST", {});
      close();
    } catch (e) {
      if (!job.current.cancelled) setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      title="上传长者视频"
      onCancel={abort}
      maskClosable={!busy}
      footer={null}
    >
      <p className="video-hint">
        支持 MP4、MOV、M4V、WebM，最大 {Math.floor(limits.maxBytes / 1048576)}{" "}
        MiB、{Math.floor(limits.maxSeconds / 60)} 分钟。上传完成后默认内部可见。
      </p>
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          title: "八段锦练习",
          category: "八段锦",
          recorded: day(),
        }}
        onFinish={upload}
        disabled={busy || !!job.current.ticket}
      >
        <Form.Item label="视频文件" required>
          <input
            aria-label="视频文件"
            type="file"
            accept="video/mp4,video/quicktime,video/webm,.m4v"
            disabled={busy || !!job.current.ticket}
            onChange={(e) => setFile(e.target.files?.[0])}
          />
        </Form.Item>
        <Form.Item
          name="title"
          label="视频标题"
          rules={[{ required: true, whitespace: true }]}
        >
          <Input maxLength={80} />
        </Form.Item>
        <Form.Item name="category" label="分类">
          <Select
            options={["八段锦", "社区活动", "生活记录"].map((value) => ({
              value,
              label: value,
            }))}
          />
        </Form.Item>
        <Form.Item
          name="recorded"
          label="拍摄日期"
          rules={[{ required: true }]}
        >
          <Input type="date" />
        </Form.Item>
        <Form.Item label="所属长者">
          <strong>{person.name}</strong> · {person.area}
        </Form.Item>
        <Form.Item name="description" label="视频说明">
          <Input.TextArea rows={2} maxLength={500} showCount />
        </Form.Item>
      </Form>
      {error && <Alert type="error" title={error} />}
      {busy && <Progress percent={progress} status="active" />}
      <Space className="video-form-actions">
        <Button onClick={abort}>取消</Button>
        <Button type="primary" loading={busy} onClick={() => form.submit()}>
          {job.current.ticket ? "重试上传" : "开始上传"}
        </Button>
      </Space>
    </Modal>
  );
}

function Player({ video, getPlayback, close }) {
  const [play, setPlay] = useState();
  const [error, setError] = useState("");
  const element = useRef();
  const [useHls, setUseHls] = useState(() =>
    Boolean(document.createElement("video").canPlayType("application/vnd.apple.mpegurl")),
  );
  const streaming = useHls && !!play?.hls;
  const resume = useRef({ time: 0, paused: false });
  const expiry = useRef(0);
  const latest = useRef(getPlayback);
  latest.current = getPlayback;
  useEffect(() => {
    let alive = true,
      busy = false;
    async function refresh() {
      if (busy) return;
      busy = true;
      try {
        const next = await latest.current();
        if (!alive) return;
        if (expiry.current < Date.now() / 1000 + 90) {
          if (element.current)
            resume.current = {
              time: element.current.currentTime,
              paused: element.current.paused,
            };
          expiry.current = next.expires;
          setPlay(next);
        }
        setError("");
      } catch (e) {
        if (alive) {
          element.current?.pause();
          setPlay(null);
          expiry.current = 0;
          setError(e.message);
        }
      } finally {
        busy = false;
      }
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  return (
    <Modal
      open
      title={video.title}
      onCancel={close}
      footer={null}
      width={760}
      destroyOnHidden
    >
      {error && (
        <Alert
          type="warning"
          title={error}
          description="可关闭后重新打开视频。"
        />
      )}
      {!play && !error && <Spin />}
      {play && (
        <video
          ref={element}
          className="care-video-player"
          src={streaming ? play.hls : play.url}
          poster={play.cover || undefined}
          controls
          playsInline
          autoPlay={!resume.current.paused}
          controlsList="nodownload"
          disablePictureInPicture
          onLoadedMetadata={() => {
            element.current.currentTime = resume.current.time;
            if (resume.current.paused) element.current.pause();
          }}
          onError={() => {
            if (streaming) {
              const time = element.current?.currentTime;
              if (time > 0) resume.current.time = time;
              setUseHls(false);
              return;
            }
            setError("播放中断，请检查网络后重新打开视频");
            element.current?.pause();
          }}
        />
      )}
      <p className="video-hint">
        {video.recorded} · {video.category}
      </p>
    </Modal>
  );
}
