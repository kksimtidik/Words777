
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

// Supabase接続
const supabaseClient = window.words777Supabase;

// 正解音・不正解音
const correctSound = new Audio("sounds/正解音.mp3");
const wrongSound = new Audio("sounds/不正解音.mp3");

correctSound.volume = 0.7;
wrongSound.volume = 1.0;

function playCorrectSound() {
  correctSound.currentTime = 0;
  correctSound.play().catch(error => {
    console.error("正解音の再生エラー:", error);
  });
}

function playWrongSound() {
  wrongSound.currentTime = 0;
  wrongSound.play().catch(error => {
    console.error("不正解音の再生エラー:", error);
  });
}

// ------------------------------------
// 基本機能
// ------------------------------------

// 配列をランダムに並び替える
function shuffle(array) {
  const result = [...array];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

// 単語の通し番号を取得
function getWordId(word) {
  return words.indexOf(word) + 1;
}

// ポイントを取得
function getPoints(word) {
  const id = getWordId(word);
  return pointsByWordId.get(id) ?? 6;
}

// ------------------------------------
// Supabaseのポイント管理
// ------------------------------------

// ポイントを読み込む
async function loadWordProgress() {
  if (!supabaseClient) {
    throw new Error("Supabaseに接続できません。");
  }

  // 48時間経過したポイントを更新
  const { error: decayError } =
    await supabaseClient.rpc("apply_point_decay");

  if (decayError) {
    throw decayError;
  }

  // 777単語のポイントを取得
  const { data, error } =
    await supabaseClient.rpc("get_word_progress");

  if (error) {
    throw error;
  }

  pointsByWordId.clear();

  data.forEach(item => {
    pointsByWordId.set(item.word_id, item.points);
  });

  // まだデータがない単語は初期値6
  for (let i = 1; i <= 777; i++) {
    if (!pointsByWordId.has(i)) {
      pointsByWordId.set(i, 6);
    }
  }
}

// 解答結果をSupabaseに保存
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

  return data;
}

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
      "8ポイント以上：" + masteredCount + "/111 (" +
      percentage + "%)";

    const weakText = document.createElement("p");
    weakText.className = "progressText";
    weakText.textContent = "苦手単語：" + weakCount + "語";

    const startButton = document.createElement("button");
    startButton.textContent = "テスト開始";
    startButton.addEventListener("click", function() {
      startGroup(i);
    });

    const weakButton = document.createElement("button");
    weakButton.className = "weakButton";
    weakButton.textContent = "苦手単語を復習";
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
    "全チャプターの苦手単語を復習（" + allWeakCount + "語）";

  weakAllButton.disabled = allWeakCount === 0;
}

// ------------------------------------
// 単語一覧
// ------------------------------------

function getPointColor(points) {
  const colors = {
    0: "#164eaa",
    1: "#2563c7",
    2: "#4384df",
    3: "#69a3ec",
    4: "#91bdf2",
    5: "#c0d9f7",
    6: "#ffffff",
    7: "#f8caca",
    8: "#f19a9a",
    9: "#e66b6b",
    10: "#c93636"
  };

  return colors[points] || "#ffffff";
}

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
    "8ポイント以上：" + masteredCount + "/111語";

  groupWords.forEach((word, index) => {
    const points = getPoints(word);

    const item = document.createElement("div");
    item.className = "wordListItem";
    item.style.backgroundColor = getPointColor(points);

    const wordArea = document.createElement("div");

    const english = document.createElement("div");
    english.className = "wordListEnglish";
    english.textContent = (start + index + 1) + ". " + word.english;

    const japanese = document.createElement("div");
    japanese.className = "wordListJapanese";
    japanese.textContent = word.japanese;

    wordArea.appendChild(english);
    wordArea.appendChild(japanese);

    const pointArea = document.createElement("div");
    pointArea.className = "wordListPoints";
    pointArea.textContent = points + " pt";

    if (points <= 2 || points >= 10) {
      pointArea.style.color = points <= 2 ? "white" : "white";
    }

    item.appendChild(wordArea);
    item.appendChild(pointArea);

    list.appendChild(item);
  });

  document.getElementById("homeScreen").hidden = true;
  document.getElementById("wordListScreen").hidden = false;
}

// 単語一覧から戻る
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

// チャプター内の苦手単語
function startWeakReview(groupNumber) {
  currentGroup = groupNumber;

  const start = (groupNumber - 1) * 111;
  const groupWords = words.slice(start, start + 111);

  selectedWords = groupWords.filter(word => {
    return getPoints(word) < 8;
  });

  if (selectedWords.length === 0) {
    alert("このチャプターに苦手単語はありません！");
    return;
  }

  currentMode = "weak";
  isReviewing = true;

  document.getElementById("homeScreen").hidden = true;
  document.getElementById("quizScreen").hidden = false;

  startQuiz();
}

// 全チャプターの苦手単語
function startAllWeakReview() {
  selectedWords = words.filter(word => {
    return getPoints(word) < 8;
  });

  if (selectedWords.length === 0) {
    alert("苦手単語はありません！");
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
    weak: "苦手単語の復習"
  };

  document.getElementById("quizMode").textContent =
    modeNames[currentMode];

  // 日本語訳が重複しない選択肢を作る
  // 選択肢は777語全体から取得する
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

  // Supabaseへポイントを保存
  try {
    const newPoints = await saveAnswer(currentWord, isCorrect);

    document.getElementById("feedback").textContent +=
      "（" + newPoints + " pt）";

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
    resultTitle.textContent = "苦手単語の解答履歴";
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

  remainingWords = shuffle(selectedWords);
  wrongWords = [];
  answerHistory = [];

  questionNumber = 0;
  score = 0;
  finished = false;
  answered = false;

  document.getElementById("homeButton").textContent =
    "テストを終了して結果を見る";

  document.getElementById("resultScreen").hidden = true;
  document.getElementById("quizScreen").hidden = false;

  showQuestion();
}

// 間違えた単語だけを復習
function startReview() {
  if (wrongWords.length === 0) return;

  clearTimeout(nextQuestionTimer);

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

  document.getElementById("resultScreen").hidden = true;
  document.getElementById("quizScreen").hidden = false;

  document.getElementById("homeButton").textContent =
    "復習を終了して結果を見る";

  showQuestion();
}

// 次の問題へ
document.getElementById("nextButton").addEventListener(
  "click",
  function() {
    if (!finished) {
      showQuestion();
    }
  }
);

// 履歴画面の復習ボタン
document.getElementById("resultReviewButton").addEventListener(
  "click",
  startReview
);

// 履歴画面から終了
document.getElementById("resultHomeButton").addEventListener(
  "click",
  function() {
    document.getElementById("resultScreen").hidden = true;
    showHomeScreen();

    finished = false;
    answered = false;
    isReviewing = false;
  }
);

// テスト中の終了ボタン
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
  document.getElementById("quizScreen").hidden = true;
  document.getElementById("resultScreen").hidden = true;
  document.getElementById("wordListScreen").hidden = true;
}

function showHomeScreen() {
  document.getElementById("loginScreen").hidden = true;
  document.getElementById("homeScreen").hidden = false;
  document.getElementById("quizScreen").hidden = true;
  document.getElementById("resultScreen").hidden = true;
  document.getElementById("wordListScreen").hidden = true;

  createGroupButtons();
}

// ログイン・新規登録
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

// ログインボタン
document.getElementById("loginButton").addEventListener(
  "click",
  function() {
    authenticate("login");
  }
);

// 新規登録ボタン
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
      console.error("ポイント読み込みエラー:", progressError);
      alert("学習データを読み込めませんでした。再読み込みしてください。");
      showLoginScreen();
    }
  } else {
    showLoginScreen();
  }
}

initializeApp();
