
/* =========================================================
   不規則動詞 スペルクイズ - app.js（nihongo-eigo がベース）
   <body data-mode="present"> なら現在形、"past" なら過去形を出題します。
   words.json は {meaning, pastMeaning, present, past} の形式です。
   ========================================================= */
(() => {
  "use strict";

  /* ---------- DOM参照 ---------- */
  const el = {
    screenStart: document.getElementById("screen-start"),
    screenQuiz: document.getElementById("screen-quiz"),
    screenResult: document.getElementById("screen-result"),

    dataStatus: document.getElementById("data-status"),
    countOptions: document.getElementById("count-options"),
    startBtn: document.getElementById("start-btn"),
    startHint: document.getElementById("start-hint"),
    mistakeHint: document.getElementById("mistake-hint"),

    progressText: document.getElementById("progress-text"),
    scoreText: document.getElementById("score-text"),
    progressFill: document.getElementById("progress-fill"),

    promptDisplay: document.getElementById("prompt-display"),
    answerForm: document.getElementById("answer-form"),
    answerInput: document.getElementById("answer-input"),
    submitBtn: document.getElementById("submit-btn"),

    feedback: document.getElementById("feedback"),
    replayRow: document.getElementById("replay-row"),
    speakBtn: document.getElementById("speak-btn"),
    speechNote: document.getElementById("speech-note"),
    nextBtn: document.getElementById("next-btn"),

    scoreFraction: document.getElementById("score-fraction"),
    scoreRate: document.getElementById("score-rate"),
    wrongSection: document.getElementById("wrong-section"),
    wrongList: document.getElementById("wrong-list"),
    reviewBtn: document.getElementById("review-btn"),
    retryBtn: document.getElementById("retry-btn"),
  };

  /* ---------- 状態 ---------- */
  const state = {
    allWords: [],
    selectedCount: 20,
    sessionWords: [],
    currentIndex: 0,
    correctCount: 0,
    wrongWords: [],      // {word, userAnswer}
    answered: false,
    lastResultWrongWords: [],
  };

  const SPEECH_SUPPORTED = "speechSynthesis" in window;
  const MODE = document.body.dataset.mode === "past" ? "past" : "present";

  /* ---------- まちがえた問題の記録（mistakes.js） ---------- */
  const MEMO = "fukisoku-kako";
  // 単語（文）ごとに記録する。words.json を差しかえても、同じ単語なら記録が続く
  function idOf(w) {
    return w.present + "|" + w.past;
  }

  /* ---------- データ読み込み ---------- */
  async function loadWords() {
    try {
      const res = await fetch("words.json");
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();

      if (!Array.isArray(data)) throw new Error("words.json の形式が不正です");

      const valid = data.filter(
        (w) => w && ["meaning", "pastMeaning", "present", "past"].every(
               (k) => typeof w[k] === "string" && w[k].trim() !== "")
      );

      state.allWords = valid;

      if (valid.length < 1) {
        showDataError("問題データがありません。words.json を確認してください。");
        return;
      }

      if (valid.length !== data.length) {
        el.dataStatus.textContent = `注意: words.json 内に読み込めない項目が ${data.length - valid.length} 件ありました。`;
      }

      el.startHint.textContent = `全 ${valid.length} 語を読み込みました。`;
      el.mistakeHint.textContent = Mistakes.hint(MEMO, valid, idOf);
      el.startBtn.disabled = false;
    } catch (err) {
      console.error(err);
      showDataError(
        "words.json を読み込めませんでした。ブラウザで直接 index.html を開いている場合、" +
        "ローカルサーバーやホスティング経由（Vercel等）で開き直してください。"
      );
    }
  }

  function showDataError(message) {
    el.dataStatus.textContent = message;
    el.startHint.textContent = "";
    el.startBtn.disabled = true;
  }

  /* ---------- ユーティリティ ---------- */
  function shuffle(array) {
    const a = array.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // 答えの比較用に文字列をそろえる。次の違いは正解として扱う:
  //  - 大文字・小文字、前後や連続する空白
  //  - 「~」「～」「...」（例: "try to ~" の答えに "try to" でもOK）
  //  - 文末などの記号 . , ! ? （例: "Happy Birthday!" に "happy birthday" でもOK）
  //  - アポストロフィの種類（' と ’）
  //  - ハイフン（thirty-eight と thirty eight）
  function normalizeAnswer(str) {
    return str
      .toLowerCase()
      .replace(/[\u2018\u2019\u02BC\u0060\u00B4]/g, "'")   // ’ ‘ ` ´ → '
      .replace(/[~\uFF5E\u301C\u2026]/g, " ")               // ~ ～ 〜 … → 空白
      .replace(/[.,!?;:"\u201C\u201D]/g, " ")                // 句読点などを除去
      .replace(/-/g, " ")                                     // ハイフン → 空白
      .replace(/\s+/g, " ")
      .trim();
  }

  /* ---------- 不規則動詞用の表示・判定 ---------- */
  // 表に書かれた形（bring(s) / have, has / read [red] など）
  function rawAnswer(word) { return MODE === "present" ? word.present : word.past; }
  // 問題として見せる日本語（過去形モードでは「持ってきた」のような過去の意味）
  function promptText(word) { return MODE === "present" ? word.meaning : word.pastMeaning; }

  // 正解として受け付ける形のリスト
  //  bring(s)    → bring, brings
  //  have, has   → have, has（どちらでも正解）
  //  am, is, are → am, is, are（どれでも正解）
  //  read [red]  → read（[ ] は発音の注記なので除く）
  function acceptedAnswers(word) {
    const list = [];
    rawAnswer(word).replace(/\s*\[.*?\]/g, "").split(",").forEach((part) => {
      part = part.trim();
      const m = part.match(/^(.+?)\((e?s)\)$/);
      if (m) list.push(m[1], m[1] + m[2]);
      else if (part) list.push(part);
    });
    return list.map(normalizeAnswer);
  }

  // 表示用: read [red] → read（発音は red）
  function showForm(raw) {
    return raw.replace(/\s*\[(.+?)\]/g, "（発音は $1）");
  }

  // 読み上げ用（bring(s) → bring、read [red] → read）
  function speechText(word) {
    return rawAnswer(word).replace(/\((e?s)\)/g, "").replace(/\s*\[.*?\]/g, "").trim();
  }

  // 「was」「were」のどちらか1つでも、「was, were」「was,were」「was were」のように
  // 並べて書いても正解。並べた場合は、どれも正しい形であることが条件。
  function isAnswerCorrect(userInput, word) {
    const user = normalizeAnswer(toHalfWidth(userInput));
    if (user === "") return false;
    const accepted = acceptedAnswers(word);
    if (accepted.includes(user)) return true;
    const parts = user.split(" ").filter(Boolean);
    return parts.length > 1 && parts.every((x) => accepted.includes(x));
  }

  // 全角英字（ｂｒｉｎｇ）で入力されても判定できるようにする
  function toHalfWidth(str) {
    return str
      .replace(/[\uFF21-\uFF3A\uFF41-\uFF5A]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/[\u3001\uFF0C\u30FB\uFF0F\/]/g, " ");
  }

  function speak(text) {
    if (!SPEECH_SUPPORTED) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-US";
      window.speechSynthesis.speak(utterance);
    } catch (err) {
      console.warn("音声再生に失敗しました:", err);
    }
  }

  function pickSessionWords(count) {
    // 前にまちがえた問題を、10問中3問まで混ぜる
    return Mistakes.mix(MEMO, shuffle(state.allWords), count, idOf);
  }

  /* ---------- 画面遷移・レンダリング ---------- */
  function showScreen(name) {
    el.screenStart.classList.toggle("hidden", name !== "start");
    el.screenQuiz.classList.toggle("hidden", name !== "quiz");
    el.screenResult.classList.toggle("hidden", name !== "result");
  }

  function renderCountOptions() {
    const buttons = el.countOptions.querySelectorAll(".count-btn");
    buttons.forEach((btn) => {
      btn.classList.toggle("is-selected", btn.dataset.count === String(state.selectedCount));
    });
  }

  function renderQuestion() {
    state.answered = false;
    const word = state.sessionWords[state.currentIndex];

    const total = state.sessionWords.length;
    const current = state.currentIndex + 1;
    el.progressText.textContent = `第 ${current} 問 / ${total} 問`;
    el.scoreText.textContent = `正解 ${state.correctCount}`;
    el.progressFill.style.width = `${((current - 1) / total) * 100}%`;

    el.promptDisplay.textContent = promptText(word);

    el.speechNote.classList.toggle("hidden", SPEECH_SUPPORTED);

    // 入力欄をリセットして有効化・フォーカス
    el.answerInput.value = "";
    el.answerInput.disabled = false;
    el.answerInput.classList.remove("is-correct", "is-wrong");
    el.submitBtn.disabled = false;
    el.submitBtn.classList.remove("hidden");

    el.feedback.className = "feedback hidden";
    el.feedback.innerHTML = "";
    el.replayRow.classList.add("hidden");
    el.nextBtn.classList.add("hidden");

    // モバイルでキーボードが自動で開くようフォーカス
    window.setTimeout(() => el.answerInput.focus(), 50);
  }

  function handleSubmit() {
    if (state.answered) return;
    const word = state.sessionWords[state.currentIndex];
    const userAnswerRaw = el.answerInput.value;

    if (userAnswerRaw.trim() === "") {
      el.answerInput.focus();
      return;
    }

    state.answered = true;
    el.answerInput.disabled = true;
    el.submitBtn.disabled = true;

    const isCorrect = isAnswerCorrect(userAnswerRaw, word);
    Mistakes.record(MEMO, idOf(word), isCorrect);

    if (isCorrect) {
      state.correctCount++;
      el.answerInput.classList.add("is-correct");
      el.feedback.className = "feedback is-correct";
      el.feedback.innerHTML = `正解！<span class="feedback-sub"></span>`;
      el.feedback.querySelector(".feedback-sub").textContent = `${word.meaning}：${word.present} ー ${showForm(word.past)}`;
    } else {
      el.answerInput.classList.add("is-wrong");
      el.feedback.className = "feedback is-wrong";
      el.feedback.innerHTML = `不正解<span class="feedback-sub"></span><span class="feedback-sub"></span>`;
      const subs = el.feedback.querySelectorAll(".feedback-sub");
      subs[0].textContent = `正解：${showForm(rawAnswer(word))}`;
      subs[1].textContent = `${word.meaning}：${word.present} ー ${showForm(word.past)}`;
      state.wrongWords.push({ word, userAnswer: userAnswerRaw.trim() });
    }

    el.scoreText.textContent = `正解 ${state.correctCount}`;
    const total = state.sessionWords.length;
    el.progressFill.style.width = `${((state.currentIndex + 1) / total) * 100}%`;

    if (SPEECH_SUPPORTED) {
      el.replayRow.classList.remove("hidden");
    }
    speak(speechText(word));

    const isLast = state.currentIndex === state.sessionWords.length - 1;
    el.nextBtn.textContent = isLast ? "結果を見る" : "次の問題";
    el.nextBtn.classList.remove("hidden");
  }

  function goToNextQuestion() {
    state.currentIndex++;
    if (state.currentIndex >= state.sessionWords.length) {
      showResult();
    } else {
      renderQuestion();
    }
  }

  function showResult() {
    if (SPEECH_SUPPORTED) window.speechSynthesis.cancel();

    const total = state.sessionWords.length;
    const percent = total > 0 ? Math.round((state.correctCount / total) * 100) : 0;

    el.scoreFraction.textContent = `${state.correctCount} / ${total} 正解`;
    el.scoreRate.textContent = `${percent}%`;

    state.lastResultWrongWords = state.wrongWords.slice();

    if (state.lastResultWrongWords.length > 0) {
      el.wrongSection.classList.remove("hidden");
      el.reviewBtn.classList.remove("hidden");
      el.wrongList.innerHTML = "";
      state.lastResultWrongWords.forEach((w) => {
        const li = document.createElement("li");
        li.innerHTML = `
          <div class="w-ja"></div>
          <div class="w-row">
            <span class="w-correct"></span>
            <span class="w-yours"></span>
          </div>
        `;
        li.querySelector(".w-ja").textContent = promptText(w.word);
        li.querySelector(".w-correct").textContent = `正解: ${showForm(rawAnswer(w.word))}`;
        li.querySelector(".w-yours").textContent = `あなたの解答: ${w.userAnswer || "(未入力)"}`;
        el.wrongList.appendChild(li);
      });
    } else {
      el.wrongSection.classList.add("hidden");
      el.reviewBtn.classList.add("hidden");
      el.wrongList.innerHTML = "";
    }

    showScreen("result");
  }

  /* ---------- イベントハンドラ ---------- */
  function startQuiz(count) {
    state.sessionWords = pickSessionWords(count);
    state.currentIndex = 0;
    state.correctCount = 0;
    state.wrongWords = [];

    if (state.sessionWords.length === 0) {
      showDataError("出題できる単語がありません。");
      showScreen("start");
      return;
    }

    showScreen("quiz");
    renderQuestion();
  }

  function startReview() {
    const reviewSource = state.lastResultWrongWords;
    if (reviewSource.length === 0) return;

    state.sessionWords = shuffle(reviewSource.map((w) => w.word));
    state.currentIndex = 0;
    state.correctCount = 0;
    state.wrongWords = [];

    showScreen("quiz");
    renderQuestion();
  }

  el.countOptions.addEventListener("click", (e) => {
    const btn = e.target.closest(".count-btn");
    if (!btn) return;
    const raw = btn.dataset.count;
    state.selectedCount = raw === "all" ? "all" : Number(raw);
    renderCountOptions();
  });

  el.startBtn.addEventListener("click", () => {
    startQuiz(state.selectedCount);
  });

  el.answerForm.addEventListener("submit", (e) => {
    e.preventDefault();
    handleSubmit();
  });

  el.speakBtn.addEventListener("click", () => {
    const word = state.sessionWords[state.currentIndex];
    if (word) speak(speechText(word));
  });

  el.nextBtn.addEventListener("click", goToNextQuestion);

  el.retryBtn.addEventListener("click", () => {
    startQuiz(state.selectedCount);
  });

  el.reviewBtn.addEventListener("click", startReview);

  // 回答後、Enterキーで次の問題へ進めるようにする
  document.addEventListener("keydown", (e) => {
    if (el.screenQuiz.classList.contains("hidden")) return;
    if (!state.answered) return;
    if (e.key === "Enter" && !el.nextBtn.classList.contains("hidden")) {
      el.nextBtn.click();
    }
  });

  /* ---------- 初期化 ---------- */
  renderCountOptions();
  loadWords();
})();
