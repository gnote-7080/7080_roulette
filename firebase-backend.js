import {initializeApp} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth, initializeAuth, inMemoryPersistence, signInAnonymously, signInWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  collection, doc, getDocFromServer, getDocsFromServer, getFirestore, runTransaction, setDoc
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const app = initializeApp(window.ROULETTE_FIREBASE);
const db = getFirestore(app);
const auth = getAuth(app);
const adminApp = initializeApp(window.ROULETTE_FIREBASE, "roulette-admin");
const adminAuth = initializeAuth(adminApp, {persistence: inMemoryPersistence});
const adminDb = getFirestore(adminApp);
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const songKey = (song) => JSON.stringify([song.title.toLowerCase(), song.artist.toLowerCase()]);
let memberSignIn;

function currentMonth() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit"
  }).format(new Date());
}

export async function monthSongs(month) {
  if (!monthPattern.test(month)) throw new Error("등록할 월을 확인해 주세요.");
  const snapshot = await getDocFromServer(doc(db, "months", month));
  return snapshot.exists() ? snapshot.data().songs : null;
}

async function recordsFor(month) {
  const members = await getDocsFromServer(collection(db, "months", month, "members"));
  return members.docs.flatMap((member) => {
    const {nickname, key, records} = member.data();
    return records.map((record) => ({...record, nickname, key}));
  });
}

async function stateFor(path) {
  const month = currentMonth();
  const period = new URLSearchParams(path.split("?")[1]).get("month") || month;
  if (!monthPattern.test(period)) throw new Error("조회 월을 확인해 주세요.");
  const [songs, list, records, currentRecords] = await Promise.all([
    monthSongs(month),
    getDocsFromServer(collection(db, "months")),
    recordsFor(period),
    period === month ? null : recordsFor(month)
  ]);
  return {month, period, songs: songs || window.ROULETTE_EXAMPLE_SONGS, sample: !songs,
    months: [...new Set([month, ...list.docs.map((item) => item.id)])].sort().reverse(),
    records, currentRecords: currentRecords || records};
}

async function memberAccount() {
  await auth.authStateReady();
  if (auth.currentUser) return auth.currentUser;
  if (!memberSignIn) {
    memberSignIn = signInAnonymously(auth).then(({user}) => user).finally(() => { memberSignIn = null; });
  }
  return memberSignIn;
}

async function draw({month, nickname, request}) {
  if (month !== currentMonth()) throw new Error("월이 바뀌었습니다. 페이지를 새로고침해 주세요.");
  const name = nickname.normalize("NFKC").trim();
  if (!name || name.length > 24) throw new Error("카페 닉네임을 입력해 주세요.");
  const key = name.toLowerCase();
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const memberId = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const owner = (await memberAccount()).uid;
  const monthRef = doc(db, "months", month);
  const memberRef = doc(db, "months", month, "members", memberId);

  return runTransaction(db, async (transaction) => {
    const monthSnapshot = await transaction.get(monthRef);
    const memberSnapshot = await transaction.get(memberRef);
    if (!monthSnapshot.exists()) throw new Error("관리자가 이달의 6곡을 등록한 뒤 추첨할 수 있습니다.");
    const songs = monthSnapshot.data().songs;
    const member = memberSnapshot.data() || {owner, nickname: name, key, slots: [], records: []};
    if (member.owner !== owner) throw new Error("이 닉네임은 이미 다른 브라우저에서 사용 중입니다.");
    const replay = member.records.find((record) => record.request === request);
    if (replay) return {slot: replay.slot, order: replay.order, song: replay, songs};
    const played = new Set(member.records.map(songKey));
    const available = songs.map((song, slot) => ({song, slot}))
      .filter(({song, slot}) => !member.slots.includes(slot) && !played.has(songKey(song)));
    if (!available.length) throw new Error("이달에 추가로 추첨할 수 있는 곡이 없습니다.");
    const {song, slot} = available[Math.floor(Math.random() * available.length)];
    const order = member.records.length + 1;
    transaction.set(memberRef, {...member, slots: [...member.slots, slot],
      records: [...member.records, {...song, slot, order, request}]});
    return {slot, order, song, songs};
  });
}

async function saveSongs({month, password, songs}) {
  if (!monthPattern.test(month)) throw new Error("등록할 월을 확인해 주세요.");
  if (songs.length !== 6) throw new Error("곡을 여섯 개 입력해 주세요.");
  const cleaned = songs.map(({title, artist, url}) => {
    const song = {title: title.trim(), artist: artist.trim(), url: url.trim()};
    if (!song.title || song.title.length > 60 || song.artist.length > 60 ||
        song.url.length > 500 || !/^https:\/\/(?:www\.|m\.)?youtube\.com\/\S+$|^https:\/\/youtu\.be\/\S+$/.test(song.url)) {
      throw new Error("곡명과 HTTPS 유튜브 영상 주소를 확인해 주세요.");
    }
    return song;
  });
  if (new Set(cleaned.map(songKey)).size !== 6) throw new Error("서로 다른 여섯 곡을 입력해 주세요.");
  if (!window.ROULETTE_ADMIN_EMAIL) throw new Error("Firebase 관리자 로그인 설정을 확인해 주세요.");
  try {
    await signInWithEmailAndPassword(adminAuth, window.ROULETTE_ADMIN_EMAIL, password);
    await setDoc(doc(adminDb, "months", month), {songs: cleaned});
  } catch (error) {
    if (error.code?.startsWith("auth/")) throw new Error("관리자 비밀번호 또는 Firebase 로그인 설정을 확인해 주세요.");
    if (error.code === "permission-denied") throw new Error("Firestore 규칙에 등록된 관리자 UID를 확인해 주세요.");
    throw error;
  } finally {
    if (adminAuth.currentUser) await signOut(adminAuth);
  }
  return {saved: true};
}

export async function firebaseApi(path, body) {
  if (path === "draw") return draw(body);
  if (path === "songs") return saveSongs(body);
  return stateFor(path);
}
