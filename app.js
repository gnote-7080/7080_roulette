const $ = (id) => document.getElementById(id);
const apiOrigin = (window.ROULETTE_API || "").trim().replace(/\/+$/, "");
const firebaseEnabled = Boolean(window.ROULETTE_FIREBASE?.projectId);
const browserOnly = !firebaseEnabled && !apiOrigin && location.hostname.endsWith(".github.io");
let firebaseModule;
const firebaseBackend = () => firebaseModule ||= import("./firebase-backend.js");
const colors = ["#973f30", "#91612c", "#42645a", "#774852", "#3c536c", "#806036"];
const canvas = $("wheel");
const ctx = canvas.getContext("2d");
const turn = 2 * Math.PI;
const slice = turn / 6;
let state;
let angle = 0;
let busy = false;
let all = false;
let sound = localStorage.getItem("7080-sound") !== "off";
let audio;
let pending;
let loadVersion = 0;

$("nickname").value = localStorage.getItem("7080-nickname") || "";

function element(tag, value, parent) {
  const node = document.createElement(tag);
  node.textContent = value;
  parent.append(node);
  return node;
}

function link(song, parent, label = "유튜브 영상") {
  const node = element("a", "", parent);
  node.className = "video-link";
  node.href = song.url;
  node.target = "_blank";
  node.rel = "noopener noreferrer";
  node.setAttribute("aria-label", song.title + " " + label + " (새 탭)");
  node.title = song.title + " " + label;
  const icon = element("span", "", node);
  icon.className = "video-play";
  icon.setAttribute("aria-hidden", "true");

  const id = youtubeVideoId(song.url);
  if (id && parent.classList.contains("song")) {
    const thumbnail = element("img", "", node);
    thumbnail.alt = "";
    thumbnail.loading = "lazy";
    thumbnail.referrerPolicy = "no-referrer";
    thumbnail.addEventListener("load", () => node.classList.add("has-thumbnail"), {once: true});
    thumbnail.addEventListener("error", () => thumbnail.remove(), {once: true});
    thumbnail.src = "https://i.ytimg.com/vi/" + id + "/mqdefault.jpg";
  }
}

function youtubeVideoId(value) {
  const url = new URL(value);
  const [, section, segment] = url.pathname.split("/");
  const id = url.hostname === "youtu.be" ? section
    : ["shorts", "live", "embed"].includes(section) ? segment
    : url.searchParams.get("v");
  return /^[A-Za-z0-9_-]{11}$/.test(id || "") ? id : null;
}

async function api(path, body) {
  if (firebaseEnabled) return (await firebaseBackend()).firebaseApi(path, body);
  if (browserOnly) return browserApi(path, body);
  const options = body ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  } : {};
  let response;
  try {
    response = await fetch(apiOrigin + "/api/" + path, options);
  } catch {
    throw new Error("공용 기록 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.");
  }
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("공용 기록 서버에 연결할 수 없습니다.");
  }
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error);
    error.definitive = response.status < 500;
    throw error;
  }
  return data;
}

function browserApi(path, body) {
  const month = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit"
  }).format(new Date());
  const configured = window.ROULETTE_MONTHLY_SONGS[month];
  const sample = configured?.length !== 6;
  const songs = sample ? window.ROULETTE_EXAMPLE_SONGS : configured;
  const storageKey = "7080-draws-" + month + (sample ? "-sample" : "");
  const records = JSON.parse(localStorage.getItem(storageKey) || "[]");
  if (!body) return {month, period: month, months: [month], songs, sample, records, currentRecords: records};
  if (path !== "draw" || body.month !== month) {
    throw new Error("월이 바뀌었습니다. 페이지를 새로고침해 주세요.");
  }
  const nickname = body.nickname;
  const key = nickname.toLowerCase();
  const previous = records.filter((record) => record.key === key);
  const replay = previous.find((record) => record.request === body.request);
  if (replay) return {slot: replay.slot, order: replay.order, song: replay, songs};
  const played = new Set(previous.map((record) => JSON.stringify([record.title, record.artist])));
  const available = songs.map((song, slot) => ({song, slot})).filter(({song}) =>
    !played.has(JSON.stringify([song.title, song.artist])));
  if (previous.length >= 6 || !available.length) {
    throw new Error("이미 이달의 여섯 곡을 모두 추첨했습니다.");
  }
  const {song, slot} = available[Math.floor(Math.random() * available.length)];
  const order = previous.length + 1;
  records.push({...song, nickname, key, slot, order, request: body.request});
  localStorage.setItem(storageKey, JSON.stringify(records));
  return {slot, order, song, songs};
}

function drawWheel(songs = state?.songs || []) {
  ctx.clearRect(0, 0, 840, 840);
  ctx.save();
  ctx.translate(420, 420);
  ctx.fillStyle = "#181210";
  ctx.strokeStyle = "#b78351";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, 406, 0, turn);
  ctx.fill();
  ctx.stroke();
  ctx.rotate(angle);
  for (let i = 0; i < 6; i++) {
    const center = -Math.PI / 2 + i * slice;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 376, center - slice / 2, center + slice / 2);
    ctx.closePath();
    ctx.fillStyle = colors[i];
    ctx.fill();
    ctx.strokeStyle = "#f4cb8840";
    ctx.stroke();
    ctx.save();
    ctx.rotate(center + Math.PI / 2);
    ctx.fillStyle = "#fff2da";
    ctx.textAlign = "center";
    ctx.font = 'bold 34px system-ui, "Malgun Gothic", sans-serif';
    const title = Array.from(songs[i]?.title || "♪");
    ctx.fillText(title.slice(0, 13).join("") + (title.length > 13 ? "…" : ""), 0, -255, 227);
    ctx.font = "24px system-ui, sans-serif";
    ctx.fillText(songs[i]?.artist || "", 0, -212, 172);
    ctx.restore();
  }
  for (const radius of [381, 390, 398]) {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, turn);
    ctx.strokeStyle = "#d39c614a";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 83, 0, turn);
  ctx.fillStyle = "#251813";
  ctx.fill();
  ctx.strokeStyle = "#efb16a";
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = "#ffe0a5";
  ctx.font = "bold 55px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("7080", 420, 420);
  ctx.textBaseline = "alphabetic";
}

function localName() {
  return $("nickname").value.normalize("NFKC").trim();
}

function monthLabel(value) {
  const [year, month] = value.split("-");
  return year + "년 " + Number(month) + "월";
}

function memberRecords(records) {
  const key = localName().toLowerCase();
  return records.filter((record) => record.key === key || record.nickname.toLowerCase() === key);
}

function renderHistory() {
  if (!state) return;
  const root = $("history");
  root.replaceChildren();
  const personal = memberRecords(state.records);
  const current = memberRecords(state.currentRecords);
  $("count").textContent = current.length + " / 6곡 추첨";
  $("spin").disabled = busy || current.length >= 6 || (firebaseEnabled && state.sample);
  $("mine").setAttribute("aria-pressed", String(!all));
  $("everyone").setAttribute("aria-pressed", String(all));
  $("period-label").hidden = !all;
  const visibility = $("history-visibility");
  if (visibility) {
    visibility.hidden = false;
    visibility.textContent = browserOnly
      ? "추첨 기록은 이 브라우저에만 저장됩니다."
      : "카페 닉네임과 추첨 결과는 이 페이지를 방문한 누구나 볼 수 있습니다.";
  }
  const groups = new Map();
  for (const row of all ? state.records : personal) {
    if (!groups.has(row.key)) groups.set(row.key, []);
    groups.get(row.key).push(row);
  }
  if (!groups.size) element("p", "아직 추첨 기록이 없어요.", root);
  for (const rows of groups.values()) {
    if (all) element("h3", rows[0].nickname, root);
    const list = element("ol", "", root);
    for (const row of rows) {
      const item = element("li", row.title + " ", list);
      link(row, item);
    }
  }
}

async function load(period = all ? $("period").value : "") {
  const version = ++loadVersion;
  const next = await api("state" + (period ? "?month=" + encodeURIComponent(period) : ""));
  if (version !== loadVersion) return;
  state = next;
  for (const id of ["mine", "everyone", "admin"]) $(id).disabled = busy;
  $("month").textContent = monthLabel(state.month);
  $("sample").hidden = !state.sample;
  if (firebaseEnabled) $("sample").textContent = "예시 곡입니다. 관리자가 이달의 6곡을 등록하면 추첨할 수 있습니다.";
  $("period").replaceChildren();
  for (const month of state.months) element("option", monthLabel(month), $("period")).value = month;
  $("period").value = state.period;
  $("songs").replaceChildren();
  state.songs.forEach((song, index) => {
    const row = element("li", "", $("songs"));
    row.className = "song";
    const swatch = element("span", "", row);
    swatch.className = "swatch";
    swatch.style.background = colors[index];
    const label = element("div", "", row);
    element("strong", song.title, label);
    if (song.artist) element("small", song.artist, label);
    link(song, row, state.sample ? "유튜브 검색" : "유튜브 영상");
  });
  if (!busy) drawWheel();
  renderHistory();
}

function tone(frequency, delay = 0, duration = 0.055, volume = 0.12) {
  if (!sound || !audio || audio.state !== "running") return;
  const time = audio.currentTime + delay;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = "triangle";
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(volume, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(time);
  oscillator.stop(time + duration);
}

async function animate(result) {
  const target = (turn - result.slot * slice) % turn;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    angle = target;
    drawWheel(result.songs);
    return;
  }
  const start = angle;
  const distance = 5 * turn + (target - start % turn + turn) % turn;
  await new Promise((resolve) => {
    const beginning = performance.now();
    let previous = -1;
    function frame(now) {
      const time = Math.min(1, (now - beginning) / 3700);
      angle = start + distance * (1 - (1 - time) ** 3);
      const tick = Math.floor((angle + slice / 2) / slice);
      if (previous !== tick) tone(240 + (tick % 6) * 38);
      previous = tick;
      drawWheel(result.songs);
      if (time < 1) requestAnimationFrame(frame);
      else resolve();
    }
    requestAnimationFrame(frame);
  });
  angle = target;
}

function showError(error) {
  $("status").textContent = error.message || "잠시 후 다시 시도해 주세요.";
}

$("draw-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const nickname = localName();
  if (busy || !state) return;
  if (!nickname) return showError(new Error("카페 닉네임을 입력해 주세요."));
  if (sound && window.AudioContext) {
    audio ||= new AudioContext();
    audio.resume().catch(() => {});
  }
  const month = state.month;
  if (!pending || pending.nickname !== nickname || pending.month !== month) {
    pending = {nickname, month, request: crypto.randomUUID()};
  }
  busy = true;
  for (const id of ["spin", "nickname", "mine", "everyone", "period", "admin"]) $(id).disabled = true;
  $("status").textContent = "선곡 중…";
  try {
    const result = await api("draw", pending);
    pending = null;
    await animate(result);
    [392, 494, 587, 784].forEach((note, i) => tone(note, i * .12, .35));
    $("status").textContent = result.order + "번째 선곡 · " + result.song.title;
    await load();
  } catch (error) {
    if (error.definitive) pending = null;
    showError(error);
  } finally {
    busy = false;
    for (const id of ["spin", "nickname", "mine", "everyone", "period", "admin"]) $(id).disabled = false;
    renderHistory();
  }
});

$("nickname").addEventListener("input", () => {
  localStorage.setItem("7080-nickname", localName());
  renderHistory();
});

function setSound() {
  $("sound").textContent = sound ? "효과음 켜짐" : "효과음 꺼짐";
  $("sound").setAttribute("aria-pressed", String(sound));
}

$("sound").onclick = () => {
  sound = !sound;
  localStorage.setItem("7080-sound", sound ? "on" : "off");
  setSound();
};
$("mine").onclick = () => { all = false; load("").catch(showError); };
$("everyone").onclick = () => { all = true; load("").catch(showError); };
$("period").onchange = () => load().catch(showError);
function editorFields(songs) {
  $("fields").replaceChildren();
  songs.forEach((song, index) => {
    const box = element("fieldset", "", $("fields"));
    element("legend", (index + 1) + "번 곡", box);
    for (const [key, label, max] of [["title", "곡명", 60], ["artist", "가수", 60], ["url", "유튜브 주소", 500]]) {
      const input = element("input", "", element("label", label, box));
      input.name = key;
      input.type = key === "url" ? "url" : "text";
      input.maxLength = max;
      input.required = key !== "artist";
      input.value = song[key];
    }
  });
}

$("admin").onclick = () => {
  if (browserOnly) {
    $("status").textContent = "관리자 편집을 사용하려면 Firebase 프로젝트를 먼저 연결해 주세요.";
    $("status").scrollIntoView({block: "nearest"});
    return;
  }
  if (!state) return;
  $("editor-status").textContent = "";
  $("edit-month-label").hidden = !firebaseEnabled;
  $("edit-month").required = firebaseEnabled;
  $("edit-month").value = state.month;
  editorFields(firebaseEnabled && state.sample ? emptySongs() : state.songs);
  $("editor").showModal();
};

function emptySongs() {
  return Array.from({length: 6}, () => ({title: "", artist: "", url: ""}));
}

$("edit-month").onchange = async () => {
  const month = $("edit-month").value;
  if (!month) return;
  $("fields").replaceChildren();
  $("editor-status").textContent = "곡 목록 불러오는 중…";
  try {
    const songs = await (await firebaseBackend()).monthSongs(month);
    if ($("edit-month").value !== month || !$("editor").open) return;
    editorFields(songs || emptySongs());
    $("editor-status").textContent = "";
  } catch (error) {
    if ($("edit-month").value === month) $("editor-status").textContent = error.message;
  }
};
$("close").onclick = () => $("editor").close();
$("editor").addEventListener("close", () => { $("password").value = ""; });
$("edit-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = event.submitter;
  submit.disabled = true;
  $("editor-status").textContent = "저장 중…";
  try {
    const songs = Array.from($("fields").children, (box) =>
      Object.fromEntries(Array.from(box.querySelectorAll("input"), (input) => [input.name, input.value])));
    if (songs.length !== 6) throw new Error("곡 목록을 불러온 뒤 다시 저장해 주세요.");
    await api("songs", {month: firebaseEnabled ? $("edit-month").value : state.month,
      password: $("password").value, songs});
    await load();
    $("editor").close();
    $("status").textContent = "곡 목록을 저장했습니다.";
  } catch (error) {
    $("editor-status").textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});

drawWheel();
setSound();
if (browserOnly) {
  $("admin").disabled = false;
  $("everyone").hidden = true;
} else {
  let refreshing = false;
  setInterval(async () => {
    if (!state || !all || busy || refreshing || document.hidden || $("editor").open) return;
    if ($("history").contains(document.activeElement) || document.activeElement === $("period")) return;
    refreshing = true;
    try {
      await load();
    } catch {
      // Keep the last loaded history visible during a temporary connection failure.
    } finally {
      refreshing = false;
    }
  }, 15000);
}
load().catch(showError);
