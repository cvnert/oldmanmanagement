import WechatPlayer from "./WechatPlayer";
import {
  View,
  ScrollView,
  Text,
  Image,
  Video,
  Picker,
  CheckboxGroup,
  Checkbox,
  Label,
  Progress,
} from "@tarojs/components";
import Taro, { useDidHide, useUnload } from "@tarojs/taro";
import { useEffect, useRef, useState } from "react";
import {
  Page,
  Section,
  Status,
  useLoad,
  Link,
  ButtonX,
  Empty,
  Field,
  confirm,
  Icon,
} from "../../components/UI";
import { api, directory } from "../../lib/api";
import { session, params, errorText } from "../../lib/session";
import { today } from "../../lib/time";
import {
  CareVideo,
  Playback,
  UploadTicket,
  videos,
  playback,
  uploadFile,
  videoStates,
} from "../../lib/videos";
import "./index.scss";

export default function VideosPage() {
  const resident = Number(params().id || 0),
    fam = session()?.mode === "family";
  const { data, setData, error, loading, refresh } = useLoad(async () => ({
    list: await videos(resident),
    people: fam ? [] : (await directory()).people,
  }));
  const [problem, setProblem] = useState("");
  const [adding, setAdding] = useState<{
    list: Awaited<ReturnType<typeof videos>>;
    people: { id: number; name: string }[];
  }>();
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState<CareVideo>(),
    [play, setPlay] = useState<Playback>();
  const [sharing, setSharing] = useState<CareVideo>(),
    [audience, setAudience] = useState<number[]>([]);
  const position = useRef(0),
    paused = useRef(false),
    playRevision = useRef(0);
  function stop() {
    playRevision.current++;
    if (play) Taro.createVideoContext("care-video")?.pause();
    setPlay(undefined);
    setPlaying(undefined);
  }
  useDidHide(stop);
  useUnload(stop);
  useEffect(() => {
    if (
      !data?.list.items.some((x) =>
        ["processing", "uploading", "deleting"].includes(x.state),
      )
    )
      return;
    let alive = true;
    const timer = setInterval(async () => {
      try {
        const list = await videos(resident);
        if (alive) setData((d) => (d ? { ...d, list } : d));
      } catch {}
    }, 10000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [data]);
  useEffect(() => {
    if (!playing) return;
    let alive = true,
      checking = false,
      expires = 0;
    const revision = playRevision.current;
    async function renew() {
      if (checking) return;
      checking = true;
      try {
        const next = await playback(playing!.id);
        if (!alive || revision !== playRevision.current) return;
        if (expires < Date.now() / 1000 + 90) {
          expires = next.expires;
          setProblem("");
          setPlay(next);
        }
      } catch (e) {
        if (alive && revision === playRevision.current) {
          expires = 0;
          Taro.createVideoContext("care-video")?.pause();
          setPlay(undefined);
          setProblem(errorText(e));
        }
      } finally {
        checking = false;
      }
    }
    renew();
    const timer = setInterval(renew, 60000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [playing]);
  async function change(
    path: string,
    method: "PUT" | "POST" | "DELETE",
    body: unknown,
  ) {
    setBusy(true);
    setProblem("");
    try {
      await api(path, method, body);
      setSharing(undefined);
      await refresh();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page title="长者风采" back>
      <Status {...{ error, loading }} retry={refresh} />
      {problem && (
        <View className="video-error">
          {problem}
          <Link onClick={() => setProblem("")}>关闭提示</Link>
        </View>
      )}
      {!fam && data && !data.list.enabled && (
        <View className="video-note">
          {session()?.demo
            ? "演示模式下不上传真实视频"
            : "视频服务尚未配置，配置完成后即可上传和播放"}
        </View>
      )}
      <View className="row between video-intro">
        <Text className="sub grow">
          {fam ? "社区分享的活动与生活记录" : "视频预览后可向家属开放"}
        </Text>
        {!fam &&
          data?.people.some((p) => p.id === resident) &&
          data.list.enabled && (
            <Link onClick={() => setAdding(data)}>上传视频</Link>
          )}
      </View>
      {data?.list.items.length === 0 && (
        <Section title="活动与日常">
          <Empty
            text={
              fam
                ? "工作人员开放视频后，会显示在这里"
                : "还没有视频，记录长者的好状态吧"
            }
          />
        </Section>
      )}
      {data?.list.items.map((v) => (
        <View className="card care-video-card" key={v.id}>
          <View
            className="video-cover"
            onClick={() => {
              if (v.state === "ready" && data.list.enabled) {
                position.current = 0;
                paused.current = false;
                setProblem("");
                stop();
                setPlaying(v);
              }
            }}
          >
            {v.cover && (
              <Image
                src={v.cover}
                mode="aspectFill"
                className="video-cover-image"
              />
            )}
            {v.state === "ready" && <Text className="video-play">▶</Text>}
            <Text className="video-duration">
              {v.state === "ready"
                ? `${Math.floor(v.duration / 60)}:${String(Math.floor(v.duration % 60)).padStart(2, "0")}`
                : videoStates[v.state]}
            </Text>
          </View>
          <View className="video-details">
            <View className="row between">
              <Text className="badge">{v.category}</Text>
              <Text className="fine">{v.recorded}</Text>
            </View>
            <Text className="row-title video-title">{v.title}</Text>
            {v.description && <Text className="note">{v.description}</Text>}
            {!fam && (
              <>
                <Text className="sub">
                  {v.residents?.some((r) => r.visible)
                    ? "已向 " +
                      v.residents
                        .filter((r) => r.visible)
                        .map((r) => r.name)
                        .join("、") +
                      " 的家属开放"
                    : "仅工作人员可见"}
                </Text>
                {v.error && <Text className="video-note">{v.error}</Text>}
                <View className="actions">
                  {v.state === "ready" && (
                    <Link
                      onClick={() => {
                        if (v.residents?.length === 1) {
                          const owner = v.residents[0];
                          const action = owner.visible
                            ? "撤回共享"
                            : "向家属开放";
                          confirm(
                            action,
                            owner.visible
                              ? "撤回后，已绑定设备将无法再次获取播放权限。"
                              : "请确认已预览《" +
                                  v.title +
                                  "》并取得出镜授权。开放后，" +
                                  owner.name +
                                  " 的所有有效绑定设备均可观看，无需重新扫码。",
                          ).then((ok) => {
                            if (ok)
                              change("videos/" + v.id + "/visibility", "PUT", {
                                residents: owner.visible ? [] : [owner.id],
                                confirmed: true,
                              });
                          });
                          return;
                        }
                        setSharing(v);
                        setAudience(
                          v.residents
                            ?.filter((r) => r.visible)
                            .map((r) => r.id) || [],
                        );
                      }}
                    >
                      {v.residents?.length === 1
                        ? v.residents[0].visible
                          ? "撤回共享"
                          : "向家属开放"
                        : "开放范围"}
                    </Link>
                  )}
                  {v.retry && (
                    <Link
                      onClick={() =>
                        !busy && change(`videos/${v.id}/retry`, "POST", {})
                      }
                    >
                      重试处理
                    </Link>
                  )}
                  {v.state !== "deleting" && (
                    <Link
                      onClick={async () => {
                        if (
                          !busy &&
                          (await confirm(
                            "删除视频",
                            "将停止共享并清理云端视频和封面，删除后无法恢复。",
                          ))
                        )
                          change(`videos/${v.id}`, "DELETE", {});
                      }}
                    >
                      删除
                    </Link>
                  )}
                </View>
              </>
            )}
          </View>
        </View>
      ))}
      {!!data?.list.next && (
        <ButtonX
          muted
          onClick={async () => {
            try {
              const next = await videos(resident, data.list.next);
              setData({
                ...data,
                list: { ...next, items: [...data.list.items, ...next.items] },
              });
            } catch (e) {
              setProblem(errorText(e));
            }
          }}
        >
          加载更多
        </ButtonX>
      )}
      {sharing && (
        <Section
          title="选择可观看的家属"
          action={<Link onClick={() => setSharing(undefined)}>取消</Link>}
        >
          <Text className="sub">按长者选择，对应的有效绑定设备可以观看。</Text>
          <CheckboxGroup
            onChange={(e) => setAudience(e.detail.value.map(Number))}
          >
            {sharing.residents?.map((r) => (
              <Label className="video-choice" key={r.id}>
                <Checkbox
                  value={String(r.id)}
                  checked={audience.includes(r.id)}
                  color="#008772"
                />
                {r.name}
              </Label>
            ))}
          </CheckboxGroup>
          <ButtonX
            className="action-after-note"
            busy={busy}
            onClick={async () => {
              if (
                !audience.length ||
                (await confirm(
                  "确认开放视频",
                  "请确认已预览视频，所有出镜者同意向所选家属展示。集体视频会展示完整画面。",
                ))
              )
                change(`videos/${sharing.id}/visibility`, "PUT", {
                  residents: audience,
                  confirmed: true,
                });
            }}
          >
            {audience.length ? "确认开放" : "撤回共享"}
          </ButtonX>
        </Section>
      )}
      {playing && (
        <View className="video-overlay" catchMove>
          <View className="video-sheet">
            <View className="row between">
              <Text className="section-title">{playing.title}</Text>
              <Link onClick={stop}>关闭</Link>
            </View>
            {play && process.env.TARO_ENV === "weapp" ? (
              <WechatPlayer
                play={play}
                position={position}
                paused={paused}
                retry={() => {
                  playRevision.current++;
                  paused.current = false;
                  setProblem("");
                  setPlay(undefined);
                  setPlaying({ ...playing });
                }}
              />
            ) : play ? (
              <Video
                id="care-video"
                src={play.url}
                poster={play.cover}
                initialTime={position.current}
                autoplay={!paused.current}
                controls
                showFullscreenBtn
                showPlayBtn
                enablePlayGesture
                showCenterPlayBtn
                objectFit="contain"
                className="video-player"
                onTimeUpdate={(e) => {
                  position.current = e.detail.currentTime;
                }}
                onPause={() => {
                  paused.current = true;
                }}
                onPlay={() => {
                  paused.current = false;
                }}
                onError={() => setProblem("播放中断，请检查网络后重新打开视频")}
              />
            ) : (
              <Text className="sub">{problem || "正在获取播放权限…"}</Text>
            )}
            {problem && <Text className="video-error">{problem}</Text>}
          </View>
        </View>
      )}
      {adding && (
        <Uploader
          data={adding}
          resident={resident}
          close={() => {
            setAdding(undefined);
            refresh();
          }}
        />
      )}
    </Page>
  );
}

async function chooseWechatVideo() {
  const result = await Taro.chooseMedia({
    count: 1,
    mediaType: ["video"],
    sourceType: ["album", "camera"],
    sizeType: ["original"],
    maxDuration: 60,
  });
  const video = result.tempFiles[0];
  if (!video?.tempFilePath) throw new Error("无法读取视频，请重新选择");
  return video;
}

function Uploader({
  data,
  resident,
  close,
}: {
  data: {
    list: Awaited<ReturnType<typeof videos>>;
    people: { id: number; name: string }[];
  };
  resident: number;
  close: () => void;
}) {
  const [title, setTitle] = useState("八段锦练习"),
    [description, setDescription] = useState(""),
    [recorded, setRecorded] = useState(today()),
    [category, setCategory] = useState("八段锦");
  const owner = data.people.find((p) => p.id === resident);
  const [file, setFile] = useState<{
    body: string | File;
    name: string;
    size: number;
  }>();
  const [busy, setBusy] = useState(false),
    [percent, setPercent] = useState(0),
    [error, setError] = useState("");
  const job = useRef<{
    ticket?: UploadTicket;
    cancel?: () => void;
    stopped: boolean;
  }>({ stopped: false });
  useEffect(
    () => () => {
      job.current.stopped = true;
      job.current.cancel?.();
    },
    [],
  );
  async function choose() {
    try {
      setError("");
      const v =
        process.env.TARO_ENV === "weapp"
          ? await chooseWechatVideo()
          : await Taro.chooseVideo({
              sourceType: ["album", "camera"],
              compressed: false,
              maxDuration: 60,
            });
      const path = v.tempFilePath;
      let size = 0;
      let body: string | File = path,
        name = path.split("/").pop()?.split("?")[0] || "video.mp4";
      if (process.env.TARO_ENV === "h5") {
        const blob = await fetch(path).then((r) => r.blob());
        name = blob.type.includes("quicktime")
          ? "video.mov"
          : blob.type.includes("webm")
            ? "video.webm"
            : "video.mp4";
        body = new File([blob], name, { type: blob.type });
        size = blob.size;
      } else {
        size = v.size;
        if (!(size > 0)) {
          size = await new Promise<number>((resolve, reject) =>
            Taro.getFileSystemManager().getFileInfo({
              filePath: path,
              success: (info) => resolve(info.size),
              fail: () =>
                reject(new Error("无法读取视频，请先将视频下载到手机再选择")),
            }),
          );
        }
        if (!(size > 0)) throw new Error("视频文件为空，请重新选择");
        if (!/\.(mp4|mov|m4v|webm)$/i.test(name)) name = "video.mp4";
      }
      if (size > data.list.maxBytes || v.duration > data.list.maxSeconds) {
        setError("视频超过大小或时长限制，请剪辑后重试");
        return;
      }
      setFile({ body, name, size });
      setError("");
    } catch (e) {
      const reason = String((e as any)?.errMsg || (e as Error)?.message || "");
      if (/cancel/i.test(reason)) return;
      if (/privacy|隐私/i.test(reason))
        setError("请先同意小程序隐私保护指引，再选择视频");
      else if (/auth|permission|denied|权限/i.test(reason))
        setError("请检查手机和微信设置中的相册或相机权限");
      else if (/^无法读取|^视频文件/.test(reason)) setError(reason);
      else
        setError(
          "选择失败，请重试或换一个本地视频" +
            ((e as any)?.errno ? "（" + (e as any).errno + "）" : ""),
        );
    }
  }
  async function abort() {
    job.current.stopped = true;
    job.current.cancel?.();
    if (job.current.ticket)
      await api(`videos/${job.current.ticket.id}`, "DELETE", {}).catch(
        () => {},
      );
    close();
  }
  async function start() {
    if (!file || !title.trim() || !owner) {
      setError("请选择视频、填写标题并关联长者");
      return;
    }
    setBusy(true);
    setError("");
    try {
      let ticket = job.current.ticket;
      if (!ticket || ticket.upload.expires < Date.now() / 1000 + 60) {
        ticket = await api<UploadTicket>("videos", "POST", {
          title,
          description,
          category,
          recorded,
          residents: [owner.id],
          filename: file.name,
          size: file.size,
        });
        job.current.ticket = ticket;
      }
      if (job.current.stopped) {
        await api(`videos/${ticket.id}`, "DELETE", {});
        return;
      }
      const upload = uploadFile(ticket, file.body, file.size, (n) => {
        if (!job.current.stopped) setPercent(n);
      });
      job.current.cancel = upload.cancel;
      await upload.done;
      if (job.current.stopped) return;
      await api(`videos/${ticket.id}/complete`, "POST", {});
      close();
    } catch (e) {
      if (!job.current.stopped) setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View className="video-overlay" catchMove>
      <ScrollView scrollY className="video-sheet video-upload">
        <View className="row between">
          <Text className="section-title">上传长者视频</Text>
          <Link onClick={abort}>取消</Link>
        </View>
        <Text className="sub">
          建议先用手机相机录制长视频，再从相册选择。最大{" "}
          {Math.floor(data.list.maxBytes / 1048576)} MiB、
          {Math.floor(data.list.maxSeconds / 60)} 分钟。上传后默认内部可见。
        </Text>
        {!(busy || job.current.ticket) ? (
          <>
            <ButtonX muted onClick={choose}>
              <Icon name="plus" />
              {file ? "重新选择视频" : "拍摄或从相册选择"}
            </ButtonX>
            {file && (
              <Text className="fine">
                已选择 · {(file.size / 1048576).toFixed(1)} MB
              </Text>
            )}
            <Field
              label="视频标题"
              value={title}
              onChange={setTitle}
              max={80}
            />
            <Picker
              mode="selector"
              range={["八段锦", "社区活动", "生活记录"]}
              onChange={(e) =>
                setCategory(
                  ["八段锦", "社区活动", "生活记录"][Number(e.detail.value)],
                )
              }
            >
              <View className="control">分类 · {category}</View>
            </Picker>
            <Picker
              mode="date"
              value={recorded}
              onChange={(e) => setRecorded(e.detail.value)}
            >
              <View className="control">拍摄日期 · {recorded}</View>
            </Picker>
            <Text className="field-label">所属长者 · {owner?.name}</Text>
            <Field
              label="视频说明"
              value={description}
              onChange={setDescription}
              area
              max={500}
            />
          </>
        ) : (
          <Text className="row-title">{title}</Text>
        )}
        {error && <Text className="video-error">{error}</Text>}
        {busy && (
          <Progress percent={percent} showInfo active activeColor="#008772" />
        )}
        <ButtonX onClick={start} busy={busy}>
          {job.current.ticket ? "重试上传" : "开始上传"}
        </ButtonX>
        <Text className="fine">
          上传文件时请保持页面打开，进入处理中后即可离开。
        </Text>
      </ScrollView>
    </View>
  );
}
