
let currentWord;
let remainingWords = [];
let selectedWords = [];
let wrongWords = [];
let answerHistory = [];

let questionNumber = 0;
let score = 0;
let answered = false;
let finished = false;
let currentGroup = 0;
let isReviewing = false;
let lastAnswerCorrect = false;
let nextQuestionTimer = null;

let currentMode = "normal";
let pointsByWordId = new Map();

// 忘却曲線・復習スケジュール
let reviewScheduleByWordId = new Map();

let currentLeaderboardType = "level";

// レベル管理
let currentUserLevel = 1;
let quizStartingLevel = null;

// 正解音の再生位置
let correctSoundStreak = 0;

// GarageBandで作った正解音
const CORRECT_SOUND_PATH = "sounds/正解音.mp3";

// GarageBandの設定
const CORRECT_SOUND_BPM = 220;
const CORRECT_SOUND_BEATS_PER_BAR = 4;
const CORRECT_SOUND_BARS = 8;

// 220 BPM・4/4拍子の1小節の長さ（秒）
const CORRECT_SOUND_BAR_DURATION =
  (60 / CORRECT_SOUND_BPM) * CORRECT_SOUND_BEATS_PER_BAR;

// Web Audio API
let correctSoundContext = null;
let correctSoundBuffer = null;
let correctSoundLoadPromise = null;
let currentCorrectSoundSource = null;

// Supabase接続
const supabaseClient = window.words777Supabase;

// 不正解音
const wrongSound = new Audio("sounds/不正解音.mp3");

wrongSound.volume = 1.0;

// ------------------------------------
// 正解音の読み込み
// ------------------------------------

async function loadCorrectSound() {
  if (correctSoundBuffer) {
    return correctSoundBuffer;
  }

  if (correctSoundLoadPromise) {
    return correctSoundLoadPromise;
  }

  correctSoundLoadPromise = (async function() {
    try {
      if (!correctSoundContext) {
        const AudioContextClass =
          window.AudioContext || window.webkitAudioContext;

        if (!AudioContextClass) {
          throw new Error("Web Audio APIに対応していません。");
        }

        correctSoundContext = new AudioContextClass();
      }

      const response = await fetch(CORRECT_SOUND_PATH);

      if (!response.ok) {
        throw new Error(
          "正解音を読み込めませんでした。ファイルの場所を確認してください。"
        );
      }

      const audioData = await response.arrayBuffer();

      correctSoundBuffer =
        await correctSoundContext.decodeAudioData(audioData);

      const requiredDuration =
        CORRECT_SOUND_BAR_DURATION * CORRECT_SOUND_BARS;

      if (correctSoundBuffer.duration < requiredDuration) {
        console.warn(
          "正解音の長さが8小節分より短い可能性があります。",
          "音声の長さ:",
          correctSoundBuffer.duration,
          "必要な長さ:",
          requiredDuration
        );
      }

      console.log(
        "正解音を読み込みました。",
        "音声の長さ:",
        correctSoundBuffer.duration,
        "秒"
      );

      return correctSoundBuffer;

    } catch (error) {
      console.error("正解音の読み込みエラー:", error);
      correctSoundLoadPromise = null;
      throw error;
    }
  })();

  return correctSoundLoadPromise;
}

// ------------------------------------
// 正解音を小節ごとに再生
// ------------------------------------

async function playCorrectSound() {
  try {
    if (!correctSoundBuffer) {
      await loadCorrectSound();
    }

    if (!correctSoundContext || !correctSoundBuffer) {
      return;
    }

    if (correctSoundContext.state === "suspended") {
      await correctSoundContext.resume();
    }

    const soundIndex =
      correctSoundStreak % CORRECT_SOUND_BARS;

    correctSoundStreak++;

    const barDuration =
      correctSoundBuffer.duration / CORRECT_SOUND_BARS;

    const startOffset =
      soundIndex * barDuration;

    const playDuration =
      Math.min(
        barDuration,
        correctSoundBuffer.duration - startOffset
      );

    const now = correctSoundContext.currentTime;

    if (currentCorrectSoundSource) {
      try {
        const oldSource = currentCorrectSoundSource;
        const oldGain = oldSource.gainNode;

        if (oldGain) {
          oldGain.gain.cancelScheduledValues(now);
          oldGain.gain.setValueAtTime(
            oldGain.gain.value,
            now
          );
          oldGain.gain.linearRampToValueAtTime(
            0,
            now + 0.015
          );

          oldSource.stop(now + 0.02);
        } else {
          oldSource.stop();
        }
      } catch (error) {
        // すでに停止している場合は無視
      }
    }

    const source =
      correctSoundContext.createBufferSource();

    source.buffer = correctSoundBuffer;

    const gainNode =
      correctSoundContext.createGain();

    source.connect(gainNode);
    gainNode.connect(correctSoundContext.destination);

    source.gainNode = gainNode;
    currentCorrectSoundSource = source;

    const fadeIn = 0.00;
    const fadeOut = 0.001;

    const fadeOutStart = Math.max(
      fadeIn,
      playDuration - fadeOut
    );

    gainNode.gain.setValueAtTime(0, now);

    gainNode.gain.linearRampToValueAtTime(
      0.7,
      now + fadeIn
    );

    gainNode.gain.setValueAtTime(
      0.7,
      now + fadeOutStart
    );

    gainNode.gain.linearRampToValueAtTime(
      0,
      now + playDuration
    );

    source.onended = function() {
      if (currentCorrectSoundSource === source) {
        currentCorrectSoundSource = null;
      }

      source.disconnect();
      gainNode.disconnect();
    };

    source.start(
      now,
      startOffset,
      playDuration
    );

    console.log(
      "正解音:",
      soundIndex + 1,
      "番目の小節",
      "再生位置:",
      startOffset.toFixed(3),
      "秒"
    );

  } catch (error) {
    console.error("正解音の再生エラー:", error);
  }
}

// ------------------------------------
// レベルアップ音・演出
// ------------------------------------

async function playLevelUpSound() {
  try {
    if (!correctSoundBuffer) {
      await loadCorrectSound();
    }

    if (!correctSoundContext || !correctSoundBuffer) {
      return;
    }

    if (correctSoundContext.state === "suspended") {
      await correctSoundContext.resume();
    }

    // MP3の8番目の部分を再生
    const segmentDuration =
      correctSoundBuffer.duration / CORRECT_SOUND_BARS;

    const startOffset =
      segmentDuration * (CORRECT_SOUND_BARS - 1);

    const playDuration = Math.min(
      segmentDuration,
      correctSoundBuffer.duration - startOffset
    );

    const now = correctSoundContext.currentTime;

    const source =
      correctSoundContext.createBufferSource();

    const gainNode =
      correctSoundContext.createGain();

    source.buffer = correctSoundBuffer;
    source.connect(gainNode);
    gainNode.connect(correctSoundContext.destination);

    gainNode.gain.setValueAtTime(0, now);

    gainNode.gain.linearRampToValueAtTime(
      0.8,
      now + Math.min(0.02, playDuration / 4)
    );

    gainNode.gain.setValueAtTime(
      0.8,
      now + Math.max(0.02, playDuration - 0.04)
    );

    gainNode.gain.linearRampToValueAtTime(
      0,
      now + playDuration
    );

    source.onended = function() {
      source.disconnect();
      gainNode.disconnect();
    };

    source.start(
      now,
      startOffset,
      playDuration
    );

  } catch (error) {
    console.error("レベルアップ音の再生エラー:", error);
  }
}

function showLevelUp(level) {
  const overlay = document.getElementById("levelUpOverlay");
  const number = document.getElementById("levelUpNumber");

  if (!overlay || !number) {
    console.error("レベルアップ演出用のHTMLがありません。");
    return;
  }

  number.textContent = "Lv." + level;
  overlay.hidden = false;

  playLevelUpSound();
}

// レベルアップ演出を閉じる
document.getElementById("levelUpCloseButton")?.addEventListener(
  "click",
  function() {
    document.getElementById("levelUpOverlay").hidden = true;
  }
);

// ------------------------------------
// 不正解音
// ------------------------------------

function playWrongSound() {
  wrongSound.currentTime = 0;

  wrongSound.play().catch(error => {
    console.error("不正解音の再生エラー:", error);
  });
}

// ------------------------------------
// 基本機能
// ------------------------------------

function shuffle(array) {
  const result = [...array];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

function getWordId(word) {
  return words.indexOf(word) + 1;
}

function getPoints(word) {
  const id = getWordId(word);
  return pointsByWordId.get(id) ?? 6;
}

// ------------------------------------
// 学習ポイントに応じた色設定
// ------------------------------------

const WORD_POINT_COLORS = {
  0: "#164eaa",
  1: "#2563c7",
  2: "#4384df",
  3: "#69a3ec",
  4: "#91bdf2",
  5: "#c0d9f7",
  6: "#ffffff",
  7: "#ffc8c8",
  8: "#ff8a8a",
  9: "#ff7474",
  10: "#ff6969"
};

function getWordPointColor(word) {
  const points = Math.max(
    0,
    Math.min(10, Number(getPoints(word)))
  );

  return WORD_POINT_COLORS[points] ?? "#ffffff";
}

// ------------------------------------
// 忘却曲線・復習間隔
// ------------------------------------

// 連続正解数に応じた復習間隔
function getReviewInterval(consecutiveCorrect) {
  if (consecutiveCorrect <= 0) return 1;
  if (consecutiveCorrect === 1) return 3;
  if (consecutiveCorrect === 2) return 7;
  if (consecutiveCorrect === 3) return 14;
  if (consecutiveCorrect === 4) return 30;

  return 45;
}

// 次の復習日時を計算
function calculateNextReviewDate(intervalDays) {
  const nextDate = new Date();

  nextDate.setDate(
    nextDate.getDate() + intervalDays
  );

  return nextDate.toISOString();
}

// 復習期限を過ぎた単語かどうか
function isReviewDue(word) {
  const wordId = getWordId(word);
  const schedule = reviewScheduleByWordId.get(wordId);

  // まだ一度も学習していない単語は対象外
  if (!schedule || !schedule.nextReviewAt) {
    return false;
  }

  return new Date(schedule.nextReviewAt).getTime() <= Date.now();
}

// 通常テスト用：復習期限を過ぎた単語を混ぜる
function createNormalQuizOrder(wordList) {
  const dueWords = [];
  const regularWords = [];

  wordList.forEach(word => {
    if (isReviewDue(word)) {
      dueWords.push(word);
    } else {
      regularWords.push(word);
    }
  });

  // 復習期限を過ぎた時間が長い順
  dueWords.sort((a, b) => {
    const aSchedule =
      reviewScheduleByWordId.get(getWordId(a));

    const bSchedule =
      reviewScheduleByWordId.get(getWordId(b));

    return (
      new Date(aSchedule.nextReviewAt).getTime() -
      new Date(bSchedule.nextReviewAt).getTime()
    );
  });

  // 通常単語はランダムにする
  const shuffledRegularWords = shuffle(regularWords);

  // 復習対象と通常単語を交互に混ぜる
  const result = [];
  const maxLength = Math.max(
    dueWords.length,
    shuffledRegularWords.length
  );

  for (let i = 0; i < maxLength; i++) {
    if (i < shuffledRegularWords.length) {
      result.push(shuffledRegularWords[i]);
    }

    if (i < dueWords.length) {
      result.push(dueWords[i]);
    }
  }

  console.log(
    "通常テストの出題順を作成しました。",
    "復習対象:",
    dueWords.length,
    "通常単語:",
    shuffledRegularWords.length
  );

  return result;
}

// ------------------------------------
// ユーザー情報・レベル
// ------------------------------------

async function loadUserProfile() {
  const {
    data: { user },
    error: userError
  } = await supabaseClient.auth.getUser();

  if (userError || !user) {
    throw userError || new Error("ユーザー情報を取得できません。");
  }

  const username =
    user.user_metadata?.username || "ユーザー";

  const { data: stats, error: statsError } =
    await supabaseClient
      .from("user_stats")
      .select("total_xp")
      .eq("user_id", user.id)
      .maybeSingle();

  if (statsError) {
    throw statsError;
  }

  const totalXP = Math.max(0, stats?.total_xp ?? 0);

  const level = Math.floor(totalXP / 100) + 1;

  currentUserLevel = level;

  const levelProgress = totalXP % 100;
  const levelProgressFill = document.getElementById("levelProgressFill");

  if (levelProgressFill) {
    levelProgressFill.style.width = levelProgress + "%";
  }

  document.getElementById("displayUsername").textContent =
    username;

  document.getElementById("displayLevel").textContent =
    "Lv." + level;

  document.getElementById("settingsCurrentUsername").textContent =
    username;

  document.getElementById("settingsCurrentLevel").textContent =
    "Lv." + level;

  document.getElementById("newUsernameInput").value = "";

  return {
    username,
    totalXP,
    level
  };
}

// ------------------------------------
// Supabaseのポイント・復習予定管理
// ------------------------------------

async function loadWordProgress() {
  if (!supabaseClient) {
    throw new Error("Supabaseに接続できません。");
  }

  // 旧ポイント減少処理はSQL側で無効化済み
  const { error: decayError } =
    await supabaseClient.rpc("apply_point_decay");

  if (decayError) {
    throw decayError;
  }

  const { data, error } =
    await supabaseClient.rpc("get_word_progress");

  if (error) {
    throw error;
  }

  pointsByWordId.clear();
  reviewScheduleByWordId.clear();

  data.forEach(item => {
    pointsByWordId.set(item.word_id, item.points);

    reviewScheduleByWordId.set(item.word_id, {
      consecutiveCorrect: item.consecutive_correct ?? 0,
      intervalDays: item.interval_days ?? 1,
      nextReviewAt: item.next_review_at ?? null
    });
  });

  // まだ記録のない単語は初期ポイント6として扱う
  for (let i = 1; i <= 777; i++) {
    if (!pointsByWordId.has(i)) {
      pointsByWordId.set(i, 6);
    }
  }

  console.log(
    "学習データを読み込みました。",
    "記録済み単語数:",
    data.length
  );
}

async function saveAnswer(word, isCorrect) {
  const wordId = getWordId(word);

  if (wordId < 1 || wordId > 777) {
    throw new Error("単語番号を取得できません。");
  }

  const { data, error } =
    await supabaseClient.rpc("answer_word", {
      p_word_id: wordId,
      p_is_correct: isCorrect,
      p_mode: currentMode
    });

  if (error) {
    throw error;
  }

  pointsByWordId.set(wordId, data);

  // ローカルの復習予定も更新する
  // これにより、同じログイン中に再テストしても
  // 古い復習予定が残らない
  const previousSchedule =
    reviewScheduleByWordId.get(wordId);

  const previousConsecutive =
    previousSchedule?.consecutiveCorrect ?? 0;

  const newConsecutive = isCorrect
    ? previousConsecutive + 1
    : 0;

  const intervalDays =
    getReviewInterval(newConsecutive);

  const nextReviewAt =
    calculateNextReviewDate(intervalDays);

  reviewScheduleByWordId.set(wordId, {
    consecutiveCorrect: newConsecutive,
    intervalDays: intervalDays,
    nextReviewAt: nextReviewAt
  });

  return data;
}

// ------------------------------------
// 設定画面
// ------------------------------------

async function showSettingsScreen() {
  document.getElementById("homeScreen").hidden = true;
  document.getElementById("settingsScreen").hidden = false;

  document.getElementById("usernameChangeMessage").textContent = "";
  document.getElementById("deleteAccountMessage").textContent = "";

  try {
    await loadUserProfile();
  } catch (error) {
    console.error("ユーザー情報取得エラー:", error);
  }
}

document.getElementById("settingsHomeButton").addEventListener(
  "click",
  function() {
    document.getElementById("settingsScreen").hidden = true;
    showHomeScreen();
  }
);

document.getElementById("settingsButton").addEventListener(
  "click",
  showSettingsScreen
);

// ------------------------------------
// ユーザー名変更
// ------------------------------------

async function changeUsername() {
  const input = document.getElementById("newUsernameInput");
  const message = document.getElementById("usernameChangeMessage");

  const username = input.value.trim().toLowerCase();

  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    message.textContent =
      "ユーザー名は半角英数字と_で3〜20文字にしてください。";
    message.style.color = "red";
    return;
  }

  message.textContent = "変更中...";
  message.style.color = "black";

  const button = document.getElementById("changeUsernameButton");
  button.disabled = true;

  try {
    const { data, error } =
      await supabaseClient.functions.invoke("username-auth", {
        body: {
          action: "change_username",
          username: username
        }
      });

    if (error) {
      let details = null;

      if (error.context && typeof error.context.json === "function") {
        try {
          details = await error.context.json();
        } catch (e) {
          console.error("エラー詳細の取得に失敗:", e);
        }
      }

      throw new Error(
        details?.error ||
        error.message ||
        "ユーザー名を変更できませんでした。"
      );
    }

    if (data?.error) {
      throw new Error(data.error);
    }

    message.textContent =
      data?.message || "ユーザー名を変更しました！";

    message.style.color = "green";

    await loadUserProfile();

    loadLeaderboard(currentLeaderboardType);

  } catch (error) {
    console.error("ユーザー名変更エラー:", error);

    message.textContent =
      error.message || "変更に失敗しました。";

    message.style.color = "red";

  } finally {
    button.disabled = false;
  }
}

document.getElementById("changeUsernameButton").addEventListener(
  "click",
  changeUsername
);

// ------------------------------------
// ログアウト
// ------------------------------------

async function logout() {
  if (!confirm("ログアウトしますか？")) {
    return;
  }

  const button = document.getElementById("logoutButton");
  button.disabled = true;

  try {
    const { error } = await supabaseClient.auth.signOut();

    if (error) {
      throw error;
    }

    pointsByWordId.clear();
    reviewScheduleByWordId.clear();

    showLoginScreen();

    document.getElementById("passwordInput").value = "";
    document.getElementById("loginMessage").textContent =
      "ログアウトしました。";

  } catch (error) {
    console.error("ログアウトエラー:", error);
    alert("ログアウトに失敗しました。");

  } finally {
    button.disabled = false;
  }
}

document.getElementById("logoutButton").addEventListener(
  "click",
  logout
);

// ------------------------------------
// アカウント削除
// ------------------------------------

async function deleteAccount() {
  const firstConfirm = confirm(
    "本当にアカウントを削除しますか？\n\n" +
    "学習記録・ポイント・経験値なども削除されます。"
  );

  if (!firstConfirm) {
    return;
  }

  const secondConfirm = confirm(
    "この操作は取り消せません。\n" +
    "本当に削除してよろしいですか？"
  );

  if (!secondConfirm) {
    return;
  }

  const button = document.getElementById("deleteAccountButton");
  const message = document.getElementById("deleteAccountMessage");

  button.disabled = true;
  message.textContent = "削除中...";
  message.style.color = "black";

  try {
    const { data, error } =
      await supabaseClient.functions.invoke("username-auth", {
        body: {
          action: "delete_account"
        }
      });

    if (error) {
      let details = null;

      if (error.context && typeof error.context.json === "function") {
        try {
          details = await error.context.json();
        } catch (e) {
          console.error("エラー詳細の取得に失敗:", e);
        }
      }

      throw new Error(
        details?.error ||
        error.message ||
        "アカウントを削除できませんでした。"
      );
    }

    if (data?.error) {
      throw new Error(data.error);
    }

    await supabaseClient.auth.signOut();

    pointsByWordId.clear();
    reviewScheduleByWordId.clear();

    message.textContent = "アカウントを削除しました。";
    message.style.color = "green";

    alert("アカウントを削除しました。");

    showLoginScreen();

    document.getElementById("usernameInput").value = "";
    document.getElementById("passwordInput").value = "";
    document.getElementById("loginMessage").textContent = "";

  } catch (error) {
    console.error("アカウント削除エラー:", error);

    message.textContent =
      error.message || "削除に失敗しました。";

    message.style.color = "red";

  } finally {
    button.disabled = false;
  }
}

document.getElementById("deleteAccountButton").addEventListener(
  "click",
  deleteAccount
);

// ------------------------------------
// ランキング
// ------------------------------------

let isLevelLeaderboardExpanded = false;

async function loadLeaderboard(type = currentLeaderboardType) {
  currentLeaderboardType = type;
  isLevelLeaderboardExpanded = false;

  const list = document.getElementById("leaderboardList");
  const message = document.getElementById("leaderboardMessage");

  const tabs = document.querySelectorAll(".leaderboardTab");

  tabs.forEach(tab => {
    tab.classList.toggle(
      "active",
      tab.dataset.type === type
    );
  });

  list.innerHTML = "";
  message.textContent = "ランキングを読み込み中...";

  document.getElementById("leaderboardToggleButton")?.remove();

  try {
    const { data, error } =
      await supabaseClient.rpc("get_leaderboard", {
        p_type: type
      });

    if (error) {
      throw error;
    }

    const displayData =
      type === "daily" || type === "monthly"
        ? data.filter(item => Number(item.points) > 0)
        : data;

    if (!displayData || displayData.length === 0) {
      message.textContent = "ランキングデータがありません。";
      return;
    }

    const { data: userData, error: userError } =
      await supabaseClient.auth.getUser();

    if (userError) {
      throw userError;
    }

    const currentUser = userData.user;

    const currentUsername =
      currentUser?.user_metadata?.username?.toLowerCase();

    const myRankingIndex = type === "level"
      ? displayData.findIndex(item =>
          (item.user_id && item.user_id === currentUser?.id) ||
          (
            currentUsername &&
            item.username?.toLowerCase() === currentUsername
          )
        )
      : -1;

    const myRanking =
      myRankingIndex >= 0
        ? displayData[myRankingIndex]
        : null;

    message.textContent = "";

    function renderRanking() {
      list.innerHTML = "";

      let rowsToDisplay;

      if (type === "level" && !isLevelLeaderboardExpanded) {
        rowsToDisplay = displayData.slice(0, 5);

        if (
          myRanking &&
          !rowsToDisplay.includes(myRanking)
        ) {
          rowsToDisplay.push(myRanking);
        }
      } else {
        rowsToDisplay = displayData;
      }

      rowsToDisplay.forEach((item, index) => {
        const row = document.createElement("div");
        row.className = "leaderboardItem";

        if (
          type === "level" &&
          myRanking &&
          item === myRanking
        ) {
          row.classList.add("currentUser");
        }

        const rank = document.createElement("div");
        rank.className = "leaderboardRank";

        rank.textContent =
          type === "level"
            ? item.rank + "位"
            : index + 1 + "位";

        const username = document.createElement("div");
        username.className = "leaderboardUsername";
        username.textContent = item.username;

        const points = document.createElement("div");
        points.className = "leaderboardPoints";

        if (type === "level") {
          points.textContent = "Lv." + item.level;
        } else {
          points.textContent = item.points + " pt";
        }

        row.appendChild(rank);
        row.appendChild(username);
        row.appendChild(points);

        list.appendChild(row);
      });

      if (type === "level" && displayData.length > 3) {
        let toggleButton =
          document.getElementById("leaderboardToggleButton");

        if (!toggleButton) {
          toggleButton = document.createElement("button");
          toggleButton.id = "leaderboardToggleButton";
          toggleButton.className = "grayButton";
          toggleButton.style.display = "block";
          toggleButton.style.margin = "18px auto";

          list.insertAdjacentElement(
            "afterend",
            toggleButton
          );
        }

        toggleButton.textContent =
          isLevelLeaderboardExpanded
            ? "閉じる"
            : "全員を表示";

        toggleButton.onclick = () => {
          isLevelLeaderboardExpanded =
            !isLevelLeaderboardExpanded;

          renderRanking();
        };
      } else {
        document.getElementById(
          "leaderboardToggleButton"
        )?.remove();
      }
    }

    renderRanking();

  } catch (error) {
    console.error("ランキング取得エラー:", error);

    message.textContent =
      "ランキングを読み込めませんでした。";
  }
}

document.querySelectorAll(".leaderboardTab").forEach(tab => {
  tab.addEventListener("click", function() {
    loadLeaderboard(this.dataset.type);
  });
});

// ------------------------------------
// チャプター選択画面
// ------------------------------------

function createGroupButtons() {
  const area = document.getElementById("groupButtons");
  area.innerHTML = "";

  for (let i = 1; i <= 7; i++) {
    const start = (i - 1) * 111 + 1;
    const end = i * 111;

    const groupWords = words.slice(start - 1, end);

    const masteredCount = groupWords.filter(word => {
      return getPoints(word) >= 8;
    }).length;

    const weakCount = groupWords.filter(word => {
      return getPoints(word) < 8;
    }).length;

    const percentage = Math.round(masteredCount / 111 * 100);

    const card = document.createElement("div");
    card.className = "groupCard";

    const title = document.createElement("h3");
    title.textContent = "チャプター " + i;

    const range = document.createElement("p");
    range.textContent = start + "〜" + end + "番";

    const progressBar = document.createElement("div");
    progressBar.className = "progressBar";

    const progressFill = document.createElement("div");
    progressFill.className = "progressFill";
    progressFill.style.width = percentage + "%";

    progressBar.appendChild(progressFill);

    const progressText = document.createElement("p");
    progressText.className = "progressText";
    progressText.textContent =
      "習得単語：" + masteredCount + "/111 (" +
      percentage + "%)";

    const weakText = document.createElement("p");
    weakText.className = "progressText";
    weakText.textContent = "未習得単語：" + weakCount + "語";

    const startButton = document.createElement("button");
    startButton.textContent = "テスト開始";
    startButton.addEventListener("click", function() {
      startGroup(i);
    });

    const weakButton = document.createElement("button");
    weakButton.className = "weakButton";
    weakButton.textContent = "未習得単語を学習";
    weakButton.disabled = weakCount === 0;
    weakButton.addEventListener("click", function() {
      startWeakReview(i);
    });

    const listButton = document.createElement("button");
    listButton.className = "grayButton";
    listButton.textContent = "単語一覧";
    listButton.addEventListener("click", function() {
      showWordList(i);
    });

    card.appendChild(title);
    card.appendChild(range);
    card.appendChild(progressBar);
    card.appendChild(progressText);
    card.appendChild(weakText);
    card.appendChild(startButton);
    card.appendChild(weakButton);
    card.appendChild(listButton);

    area.appendChild(card);
  }

  const allWeakCount = words.filter(word => {
    return getPoints(word) < 8;
  }).length;

  const weakAllButton = document.getElementById("weakAllButton");
  weakAllButton.textContent =
    "全チャプターの未習得単語を学習（" + allWeakCount + "語）";

  weakAllButton.disabled = allWeakCount === 0;
}

// ------------------------------------
// 単語一覧
// ------------------------------------

function showWordList(groupNumber) {
  currentGroup = groupNumber;

  const start = (groupNumber - 1) * 111;
  const groupWords = words.slice(start, start + 111);

  const list = document.getElementById("wordList");
  list.innerHTML = "";

  document.getElementById("wordListTitle").textContent =
    "チャプター " + groupNumber + " の単語一覧";

  const masteredCount = groupWords.filter(word => {
    return getPoints(word) >= 8;
  }).length;

  document.getElementById("wordListProgress").textContent =
    "習得単語：" + masteredCount + "/111語";

  groupWords.forEach((word, index) => {
    const points = getPoints(word);

    const item = document.createElement("div");
    item.className = "wordListItem";

    // 学習ポイントに応じた背景色
    item.style.backgroundColor = getWordPointColor(word);

    // 濃い背景では文字を白くする
    if (points <= 2) {
      item.style.color = "#ffffff";
    } else {
      item.style.color = "#222222";
    }

    const wordArea = document.createElement("div");

    const english = document.createElement("div");
    english.className = "wordListEnglish";
    english.textContent =
      (start + index + 1) + ". " + word.english;

    const japanese = document.createElement("div");
    japanese.className = "wordListJapanese";
    japanese.textContent = word.japanese;

    // 日本語の文字色も背景に合わせる
    japanese.style.color =
      points <= 2 ? "#ffffff" : "#444444";

    wordArea.appendChild(english);
    wordArea.appendChild(japanese);

    item.appendChild(wordArea);
    list.appendChild(item);
  });

  document.getElementById("homeScreen").hidden = true;
  document.getElementById("wordListScreen").hidden = false;
}

document.getElementById("wordListHomeButton").addEventListener(
  "click",
  function() {
    document.getElementById("wordListScreen").hidden = true;
    showHomeScreen();
  }
);

// ------------------------------------
// テスト開始
// ------------------------------------

function startGroup(groupNumber) {
  currentGroup = groupNumber;

  const start = (groupNumber - 1) * 111;
  const end = groupNumber * 111;

  selectedWords = words.slice(start, end);

  if (selectedWords.length !== 111) {
    alert("単語数が111語ではありません。words.jsを確認してください。");
    return;
  }

  currentMode = "normal";
  isReviewing = false;

  document.getElementById("homeScreen").hidden = true;
  document.getElementById("resultScreen").hidden = true;
  document.getElementById("quizScreen").hidden = false;

  startQuiz();
}

function startWeakReview(groupNumber) {
  currentGroup = groupNumber;

  const start = (groupNumber - 1) * 111;
  const groupWords = words.slice(start, start + 111);

  selectedWords = groupWords.filter(word => {
    return getPoints(word) < 8;
  });

  if (selectedWords.length === 0) {
    alert("このチャプターに未習得単語はありません！");
    return;
  }

  currentMode = "weak";
  isReviewing = true;

  document.getElementById("homeScreen").hidden = true;
  document.getElementById("quizScreen").hidden = false;

  startQuiz();
}

function startAllWeakReview() {
  selectedWords = words.filter(word => {
    return getPoints(word) < 8;
  });

  if (selectedWords.length === 0) {
    alert("未習得単語はありません！");
    return;
  }

  currentGroup = 0;
  currentMode = "weak";
  isReviewing = true;

  document.getElementById("homeScreen").hidden = true;
  document.getElementById("quizScreen").hidden = false;

  startQuiz();
}

document.getElementById("weakAllButton").addEventListener(
  "click",
  startAllWeakReview
);

// ------------------------------------
// 問題表示
// ------------------------------------

function showQuestion() {
  clearTimeout(nextQuestionTimer);

  if (remainingWords.length === 0) {
    showResult();
    return;
  }

  questionNumber++;
  answered = false;
  lastAnswerCorrect = false;

  currentWord = remainingWords.pop();

  document.getElementById("progress").textContent =
    "第" + questionNumber + "問 / " + answerHistory.length +
    "問解答済み";

  document.getElementById("score").textContent =
    "正解数：" + score;

  document.getElementById("question").textContent =
    currentWord.english;

  document.getElementById("feedback").textContent = "";
  document.getElementById("nextButton").hidden = true;

  const modeNames = {
    normal: "通常テスト",
    review: "間違えた単語の復習",
    weak: "未習得単語の学習"
  };

  document.getElementById("quizMode").textContent =
    modeNames[currentMode];

  const shuffledWrongWords = shuffle(
    words.filter(word => word !== currentWord)
  );

  const choices = [currentWord];

  for (const word of shuffledWrongWords) {
    const alreadyExists = choices.some(
      choice => choice.japanese === word.japanese
    );

    if (!alreadyExists) {
      choices.push(word);
    }

    if (choices.length === 8) {
      break;
    }
  }

  const finalChoices = shuffle(choices);

  finalChoices.push({
    english: "わからない",
    japanese: "わからない"
  });

  const choicesArea = document.getElementById("choices");
  choicesArea.innerHTML = "";

  finalChoices.forEach((word, index) => {
    const button = document.createElement("button");

    button.textContent =
      (index + 1) + ". " + word.japanese;

    button.dataset.answer = word.japanese;

    button.addEventListener("click", function() {
      checkAnswer(word, button);
    });

    choicesArea.appendChild(button);
  });
}

// ------------------------------------
// 答え合わせ・ポイント保存
// ------------------------------------

async function checkAnswer(selectedWord, selectedButton) {
  if (answered) return;

  answered = true;

  const buttons = document.querySelectorAll("#choices button");

  buttons.forEach(button => {
    button.disabled = true;
  });

  const isCorrect = selectedWord === currentWord;
  lastAnswerCorrect = isCorrect;

  answerHistory.push({
    english: currentWord.english,
    japanese: currentWord.japanese,
    isCorrect: isCorrect
  });

  if (isCorrect) {
    document.getElementById("feedback").textContent = "正解！";
    document.getElementById("feedback").style.color = "green";

    playCorrectSound();
    selectedButton.classList.add("correct");

    score++;
  } else {
    playWrongSound();

    correctSoundStreak = 0;

    if (selectedWord.english === "わからない") {
      document.getElementById("feedback").textContent =
        "正解は「" + currentWord.japanese + "」です！";
    } else {
      document.getElementById("feedback").textContent =
        "不正解！ 正解は「" + currentWord.japanese + "」";

      selectedButton.classList.add("incorrect");
    }

    document.getElementById("feedback").style.color = "red";

    wrongWords.push(currentWord);

    buttons.forEach(button => {
      if (button.dataset.answer === currentWord.japanese) {
        button.classList.add("correct");
      }
    });
  }

  document.getElementById("score").textContent =
    "正解数：" + score;

  try {
    await saveAnswer(currentWord, isCorrect);

    try {
      await loadUserProfile();
    } catch (profileError) {
      console.error("レベル更新エラー:", profileError);
    }

  } catch (error) {
    console.error("ポイント保存エラー:", error);

    document.getElementById("feedback").textContent +=
      "（ポイント保存に失敗しました）";
  }

  if (isCorrect) {
    document.getElementById("nextButton").hidden = true;

    nextQuestionTimer = setTimeout(function() {
      showQuestion();
    }, 500);

  } else {
    document.getElementById("nextButton").hidden = false;

    if (remainingWords.length === 0) {
      document.getElementById("nextButton").textContent = "結果を見る";
    } else {
      document.getElementById("nextButton").textContent = "次の問題へ";
    }
  }
}

// ------------------------------------
// 解答履歴画面
// ------------------------------------

function showResult() {
  clearTimeout(nextQuestionTimer);

  finished = true;

  document.getElementById("quizScreen").hidden = true;
  document.getElementById("resultScreen").hidden = false;

  const resultTitle = document.getElementById("resultTitle");
  const resultScore = document.getElementById("resultScore");
  const historyList = document.getElementById("historyList");

  if (currentMode === "weak") {
    resultTitle.textContent = "未習得単語の解答履歴";
  } else if (currentMode === "review") {
    resultTitle.textContent = "復習の解答履歴";
  } else {
    resultTitle.textContent = "テストの解答履歴";
  }

  resultScore.textContent =
    answerHistory.length + "問中 " + score + "問正解！";

  historyList.innerHTML = "";

  answerHistory.forEach((item, index) => {
    const historyItem = document.createElement("div");
    historyItem.className = "historyItem";

    const wordArea = document.createElement("div");

    const english = document.createElement("div");
    english.className = "historyWord";
    english.textContent =
      (index + 1) + ". " + item.english;

    const japanese = document.createElement("div");
    japanese.className = "historyJapanese";
    japanese.textContent = item.japanese;

    wordArea.appendChild(english);
    wordArea.appendChild(japanese);

    const status = document.createElement("div");
    status.className = "historyStatus";

    if (item.isCorrect) {
      status.textContent = "○ 正解";
      status.classList.add("correct");
    } else {
      status.textContent = "× 不正解";
      status.classList.add("incorrect");
    }

    historyItem.appendChild(wordArea);
    historyItem.appendChild(status);

    historyList.appendChild(historyItem);
  });

  document.getElementById("resultReviewButton").hidden =
    wrongWords.length === 0;

  document.getElementById("resultHomeButton").hidden = false;
}

// ------------------------------------
// テスト開始・復習
// ------------------------------------

function startQuiz() {
  clearTimeout(nextQuestionTimer);

  quizStartingLevel = currentUserLevel;

  // 通常テストだけ、復習期限を過ぎた単語を自動で混ぜる
  if (currentMode === "normal") {
    remainingWords = createNormalQuizOrder(selectedWords);
  } else {
    remainingWords = shuffle(selectedWords);
  }

  wrongWords = [];
  answerHistory = [];

  questionNumber = 0;
  score = 0;
  finished = false;
  answered = false;

  correctSoundStreak = 0;

  loadCorrectSound().catch(error => {
    console.error("正解音の事前読み込みに失敗:", error);
  });

  document.getElementById("homeButton").textContent =
    "テストを終了して結果を見る";

  document.getElementById("resultScreen").hidden = true;
  document.getElementById("quizScreen").hidden = false;

  showQuestion();
}

function startReview() {
  if (wrongWords.length === 0) return;

  clearTimeout(nextQuestionTimer);

  quizStartingLevel = currentUserLevel;

  selectedWords = [...wrongWords];
  remainingWords = shuffle([...wrongWords]);

  wrongWords = [];
  answerHistory = [];

  questionNumber = 0;
  score = 0;
  finished = false;
  answered = false;
  isReviewing = true;
  currentMode = "review";

  correctSoundStreak = 0;

  document.getElementById("resultScreen").hidden = true;
  document.getElementById("quizScreen").hidden = false;

  document.getElementById("homeButton").textContent =
    "復習を終了して結果を見る";

  showQuestion();
}

// ------------------------------------
// 次の問題へ
// ------------------------------------

document.getElementById("nextButton").addEventListener(
  "click",
  function() {
    if (!finished) {
      showQuestion();
    }
  }
);

// ------------------------------------
// 履歴画面の復習ボタン
// ------------------------------------

document.getElementById("resultReviewButton").addEventListener(
  "click",
  startReview
);

// ------------------------------------
// 履歴画面からホームへ
// ------------------------------------

document.getElementById("resultHomeButton").addEventListener(
  "click",
  async function() {
    const startingLevel = quizStartingLevel;
    let latestProfile = null;

    try {
      latestProfile = await loadUserProfile();
    } catch (error) {
      console.error("レベル確認エラー:", error);
    }

    document.getElementById("resultScreen").hidden = true;
    showHomeScreen();

    finished = false;
    answered = false;
    isReviewing = false;
    quizStartingLevel = null;

    if (
      latestProfile &&
      startingLevel !== null &&
      latestProfile.level > startingLevel
    ) {
      showLevelUp(latestProfile.level);
    }
  }
);

// ------------------------------------
// テスト中の終了ボタン
// ------------------------------------

document.getElementById("homeButton").addEventListener(
  "click",
  function() {
    const message = isReviewing
      ? "復習を終了して、解答履歴を確認しますか？"
      : "テストを終了して、解答履歴を確認しますか？";

    if (!confirm(message)) return;

    clearTimeout(nextQuestionTimer);

    if (isReviewing) {
      const existingWords = new Set(
        wrongWords.map(word => word.english)
      );

      remainingWords.forEach(word => {
        if (!existingWords.has(word.english)) {
          wrongWords.push(word);
          existingWords.add(word.english);
        }
      });
    }

    showResult();
  }
);

// ------------------------------------
// キーボード操作
// ------------------------------------

document.addEventListener("keydown", function(event) {
  if (
    /^[1-9]$/.test(event.key) &&
    !answered &&
    !finished &&
    !document.getElementById("quizScreen").hidden
  ) {
    const number = Number(event.key) - 1;
    const buttons = document.querySelectorAll("#choices button");

    if (buttons[number]) {
      buttons[number].click();
    }
  }

  if (
    event.key === "Enter" &&
    answered &&
    !lastAnswerCorrect &&
    !document.getElementById("quizScreen").hidden
  ) {
    document.getElementById("nextButton").click();
  }
});

// ------------------------------------
// ログイン・新規登録
// ------------------------------------

function showLoginScreen() {
  document.getElementById("loginScreen").hidden = false;
  document.getElementById("homeScreen").hidden = true;
  document.getElementById("settingsScreen").hidden = true;
  document.getElementById("quizScreen").hidden = true;
  document.getElementById("resultScreen").hidden = true;
  document.getElementById("wordListScreen").hidden = true;
}

function showHomeScreen() {
  document.getElementById("loginScreen").hidden = true;
  document.getElementById("homeScreen").hidden = false;
  document.getElementById("settingsScreen").hidden = true;
  document.getElementById("quizScreen").hidden = true;
  document.getElementById("resultScreen").hidden = true;
  document.getElementById("wordListScreen").hidden = true;

  createGroupButtons();

  loadUserProfile().catch(error => {
    console.error("ユーザー情報取得エラー:", error);
  });

  loadLeaderboard(currentLeaderboardType);
}

async function authenticate(action) {
  const username =
    document.getElementById("usernameInput").value.trim().toLowerCase();

  const password =
    document.getElementById("passwordInput").value;

  const message = document.getElementById("loginMessage");

  message.textContent = "処理中...";
  message.style.color = "black";

  try {
    const { data, error } =
      await supabaseClient.functions.invoke("username-auth", {
        body: {
          action: action,
          username: username,
          password: password
        }
      });

    if (error) {
      let details = null;

      if (error.context && typeof error.context.json === "function") {
        try {
          details = await error.context.json();
        } catch (e) {
          console.error("エラー詳細の取得に失敗:", e);
        }
      }

      throw new Error(
        details?.error ||
        error.message ||
        "認証に失敗しました。"
      );
    }

    if (!data || !data.session) {
      throw new Error(data?.error || "セッションを取得できませんでした。");
    }

    const { error: sessionError } =
      await supabaseClient.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token
      });

    if (sessionError) {
      throw sessionError;
    }

    await loadWordProgress();

    loadCorrectSound().catch(error => {
      console.error("正解音の読み込みエラー:", error);
    });

    message.textContent = "ログイン成功！";
    message.style.color = "green";

    showHomeScreen();

  } catch (error) {
    console.error("認証エラー:", error);

    message.textContent =
      error.message || "エラーが発生しました。";

    message.style.color = "red";
  }
}

document.getElementById("loginButton").addEventListener(
  "click",
  function() {
    authenticate("login");
  }
);

document.getElementById("signupButton").addEventListener(
  "click",
  function() {
    authenticate("signup");
  }
);

// ------------------------------------
// アプリ起動
// ------------------------------------

async function initializeApp() {
  if (!supabaseClient) {
    console.error("Supabaseが読み込まれていません。");
    showLoginScreen();
    return;
  }

  loadCorrectSound().catch(error => {
    console.error("正解音の読み込みエラー:", error);
  });

  const { data, error } = await supabaseClient.auth.getSession();

  if (error) {
    console.error(error);
    showLoginScreen();
    return;
  }

  if (data.session) {
    try {
      await loadWordProgress();
      showHomeScreen();
    } catch (progressError) {
      console.error("学習データ読み込みエラー:", progressError);
      alert("学習データを読み込めませんでした。再読み込みしてください。");
      showLoginScreen();
    }
  } else {
    showLoginScreen();
  }
}

initializeApp();
