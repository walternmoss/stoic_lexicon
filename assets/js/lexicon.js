(() => {
  const DATA_URL = "./data/lexicon_data.json";

  const state = {
    allTerms: [],
    filteredTerms: [],
    deckTerms: [],
    expandedIds: new Set(),
    tier: "core",
    domain: "all",
    query: "",
    cardIndex: 0,
    isFlipped: false,
    isFullscreen: false
  };

  let activeAudio = null;
  let deferredInstallPrompt = null;
  let toastTimer = null;

  const els = {
    list: document.getElementById("sl-lexicon-list"),
    empty: document.getElementById("sl-empty-state"),
    resultsSummary: document.getElementById("sl-results-summary"),
    deckCount: document.getElementById("sl-deck-count"),
    search: document.getElementById("sl-search"),
    tierPills: document.querySelectorAll(".sl-pill"),
    domainChips: document.querySelectorAll(".sl-domain-chip"),
    resetBtn: document.getElementById("sl-reset-filters-btn"),
    openDeckBtn: document.getElementById("sl-open-deck-btn"),
    overlay: document.getElementById("sl-deck-overlay"),
    shell: document.getElementById("sl-deck-shell"),
    closeDeckBtn: document.getElementById("sl-close-deck-btn"),
    deckTierSelect: document.getElementById("sl-deck-tier-select"),
    shuffleBtn: document.getElementById("sl-shuffle-btn"),
    fullscreenBtn: document.getElementById("sl-fullscreen-btn"),
    card: document.getElementById("sl-flashcard"),
    cardCounter: document.getElementById("sl-card-counter"),
    cardDomain: document.getElementById("sl-card-domain"),
    cardTier: document.getElementById("sl-card-tier"),
    cardTranslit: document.getElementById("sl-card-translit"),
    cardGreek: document.getElementById("sl-card-greek"),
    cardAudioBtn: document.getElementById("sl-card-audio-btn"),
    backAudioBtn: document.getElementById("sl-back-audio-btn"),
    backTranslit: document.getElementById("sl-back-translit"),
    backGreek: document.getElementById("sl-back-greek"),
    cardDef: document.getElementById("sl-card-def"),
    prevBtn: document.getElementById("sl-prev-btn"),
    flipBtn: document.getElementById("sl-flip-btn"),
    nextBtn: document.getElementById("sl-next-btn"),
    installBtn: document.getElementById("sl-install-btn"),
    installModal: document.getElementById("sl-install-modal"),
    installCloseBtn: document.getElementById("sl-install-close-btn"),
    nativeInstallBox: document.getElementById("sl-native-install-box"),
    nativeInstallTrigger: document.getElementById("sl-native-install-trigger"),
    toast: document.getElementById("sl-toast")
  };

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    if (!els.toast) return;
    els.toast.textContent = msg;
    els.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.add("hidden");
    }, 3200);
  }

  function stopAudio() {
    if (activeAudio) {
      activeAudio.pause();
      activeAudio.currentTime = 0;
      activeAudio = null;
    }
    document.querySelectorAll(".sl-audio-btn.is-playing").forEach((btn) => {
      btn.classList.remove("is-playing");
    });
  }

  function playTermAudio(term, triggerBtn = null) {
    if (!term || !term.audioFile) {
      showToast(`Pronunciation guide: ${term ? term.pronunciation : "unavailable"}`);
      return;
    }
    stopAudio();

    const src = term.audioFile.startsWith("./") ? term.audioFile : `./${term.audioFile}`;
    const audio = new Audio(src);
    activeAudio = audio;

    if (triggerBtn) triggerBtn.classList.add("is-playing");

    audio.addEventListener("ended", () => {
      if (triggerBtn) triggerBtn.classList.remove("is-playing");
      activeAudio = null;
    });

    audio.addEventListener("error", () => {
      if (triggerBtn) triggerBtn.classList.remove("is-playing");
      activeAudio = null;
      showToast(`Audio clip not rendered yet — Guide: ${term.pronunciation}`);
    });

    audio.play().catch(() => {
      if (triggerBtn) triggerBtn.classList.remove("is-playing");
      activeAudio = null;
      showToast(`Audio clip not rendered yet — Guide: ${term.pronunciation}`);
    });
  }

  function matchesFilters(term, tierOverride = state.tier) {
    if (tierOverride !== "all" && term.tier !== tierOverride) return false;
    if (state.domain !== "all" && term.domain !== state.domain) return false;
    if (state.query) {
      const q = state.query.toLowerCase();
      const haystack = [
        term.transliteration,
        term.greek,
        term.cardDef,
        term.fullDef,
        term.literal
      ].join(" ").toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  }

  function compareTermsAlpha(a, b) {
    return String(a.transliteration || "").localeCompare(
      String(b.transliteration || ""),
      "en",
      { sensitivity: "base" }
    );
  }

  function applyFilters() {
    state.filteredTerms = state.allTerms
      .filter((t) => matchesFilters(t))
      .sort(compareTermsAlpha);
    if (els.deckCount) els.deckCount.textContent = state.filteredTerms.length;
    const scopeLabel =
      state.tier === "core"
        ? "Core"
        : state.tier === "expanded"
        ? "Expanded"
        : "Core + Expanded";
    if (els.resultsSummary) {
      els.resultsSummary.textContent = `Showing ${state.filteredTerms.length} ${scopeLabel} term${
        state.filteredTerms.length === 1 ? "" : "s"
      }`;
    }
    renderLexicon();
  }

  function renderLexicon() {
    if (!state.filteredTerms.length) {
      els.list.innerHTML = "";
      els.empty.classList.remove("hidden");
      return;
    }
    els.empty.classList.add("hidden");

    els.list.innerHTML = state.filteredTerms
      .map((term) => {
        const isOpen = state.expandedIds.has(term.id);
        const tierBadgeClass =
          term.tier === "core" ? "sl-badge sl-badge-core" : "sl-badge sl-badge-expanded";
        const tierLabel = term.tier === "core" ? "Core" : "Expanded";
        const toggleLabel = isOpen ? "Collapse" : "Expand";
        const toggleArrow = isOpen ? "&#9652;" : "&#9662;";

        return `
          <article class="sl-row${isOpen ? " is-open" : ""}">
            <div class="sl-row-header">
              <button
                type="button"
                class="sl-audio-btn sl-audio-btn-sm"
                data-audio-id="${escapeHtml(term.id)}"
                title="Play pronunciation"
                aria-label="Play pronunciation for ${escapeHtml(term.transliteration)}"
              >
                <span aria-hidden="true">&#9654;</span> Pronounce
              </button>

              <button
                type="button"
                class="sl-row-text-btn"
                aria-expanded="${isOpen}"
                data-expand-id="${escapeHtml(term.id)}"
              >
                <span class="sl-row-main">
                  <span class="sl-row-head-line">
                    <span class="sl-row-translit">${escapeHtml(term.transliteration)}</span>
                    <span class="sl-row-dot" aria-hidden="true">&middot;</span>
                    <span class="sl-row-greek">${escapeHtml(term.greek)}</span>
                  </span>
                  <span class="sl-row-literal">${escapeHtml(term.literal)}</span>
                </span>
              </button>

              <button
                type="button"
                class="sl-row-toggle-btn"
                aria-expanded="${isOpen}"
                data-expand-id="${escapeHtml(term.id)}"
              >
                <span>${toggleLabel}</span>
                <span class="sl-row-arrow" aria-hidden="true">${toggleArrow}</span>
              </button>
            </div>

            <div class="sl-row-panel${isOpen ? "" : " hidden"}">
              <div class="sl-row-meta">
                <span class="${tierBadgeClass}">${tierLabel}</span>
                <span class="sl-badge">${escapeHtml(term.domain)}</span>
                <span class="sl-row-phonetic">Guide: ${escapeHtml(term.pronunciation)}</span>
              </div>
              <p class="sl-row-def">${escapeHtml(term.fullDef)}</p>
              <p class="sl-row-nuance"><strong>Stoic Nuance:</strong> ${escapeHtml(term.nuance)}</p>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function toggleRowExpand(termId) {
    if (state.expandedIds.has(termId)) {
      state.expandedIds.delete(termId);
    } else {
      state.expandedIds.add(termId);
    }
    renderLexicon();
  }

  function openDeck() {
    if (!els.overlay || !els.card) return;
    if (els.deckTierSelect) els.deckTierSelect.value = state.tier;
    state.deckTerms = state.filteredTerms.length
      ? [...state.filteredTerms]
      : state.allTerms.filter((t) => t.tier === "core").sort(compareTermsAlpha);
    state.cardIndex = 0;
    state.isFlipped = false;
    renderCard();
    els.overlay.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    els.card.focus();
  }

  function closeDeck() {
    if (!els.overlay) return;
    stopAudio();
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    state.isFullscreen = false;
    els.overlay.classList.remove("is-fullscreen");
    if (els.fullscreenBtn) els.fullscreenBtn.textContent = "Full Screen";
    els.overlay.classList.add("hidden");
    document.body.style.overflow = "";
  }

  function updateDeckScope(newTier) {
    stopAudio();
    state.tier = newTier;
    els.tierPills.forEach((pill) => {
      pill.classList.toggle("is-active", pill.dataset.tier === newTier);
    });
    applyFilters();
    state.deckTerms = state.filteredTerms.length
      ? [...state.filteredTerms]
      : state.allTerms.filter((t) => (newTier === "all" ? true : t.tier === newTier)).sort(compareTermsAlpha);
    state.cardIndex = 0;
    state.isFlipped = false;
    renderCard();
  }

  function shuffleDeck() {
    stopAudio();
    for (let i = state.deckTerms.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [state.deckTerms[i], state.deckTerms[j]] = [state.deckTerms[j], state.deckTerms[i]];
    }
    state.cardIndex = 0;
    state.isFlipped = false;
    renderCard();
  }

  function renderCard() {
    if (!state.deckTerms.length || !els.card) return;
    const term = state.deckTerms[state.cardIndex];
    els.card.classList.toggle("is-flipped", state.isFlipped);
    if (els.cardCounter) els.cardCounter.textContent = `${state.cardIndex + 1} / ${state.deckTerms.length}`;
    if (els.cardDomain) els.cardDomain.textContent = term.domain;
    if (els.cardTier) {
      els.cardTier.textContent = term.tier === "core" ? "Core" : "Expanded";
      els.cardTier.className =
        term.tier === "core" ? "sl-badge sl-badge-core" : "sl-badge sl-badge-expanded";
    }

    if (els.cardTranslit) els.cardTranslit.textContent = term.transliteration;
    if (els.cardGreek) els.cardGreek.textContent = term.greek;

    if (els.backTranslit) els.backTranslit.textContent = term.transliteration;
    if (els.backGreek) els.backGreek.textContent = term.greek;
    if (els.cardDef) els.cardDef.textContent = term.cardDef;
  }

  function flipCard() {
    if (!els.card) return;
    state.isFlipped = !state.isFlipped;
    els.card.classList.toggle("is-flipped", state.isFlipped);
  }

  function nextCard() {
    if (!state.deckTerms.length) return;
    stopAudio();
    state.cardIndex = (state.cardIndex + 1) % state.deckTerms.length;
    state.isFlipped = false;
    renderCard();
  }

  function prevCard() {
    if (!state.deckTerms.length) return;
    stopAudio();
    state.cardIndex = (state.cardIndex - 1 + state.deckTerms.length) % state.deckTerms.length;
    state.isFlipped = false;
    renderCard();
  }

  function toggleFullscreen() {
    if (!els.overlay || !els.shell) return;
    const wantsFullscreen = !state.isFullscreen;
    state.isFullscreen = wantsFullscreen;
    els.overlay.classList.toggle("is-fullscreen", wantsFullscreen);
    if (els.fullscreenBtn) {
      els.fullscreenBtn.textContent = wantsFullscreen ? "Exit Full Screen" : "Full Screen";
    }

    if (wantsFullscreen && els.shell.requestFullscreen && !document.fullscreenElement) {
      els.shell.requestFullscreen().catch(() => {});
    } else if (!wantsFullscreen && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  }

  let touchStartX = 0;
  let touchStartY = 0;
  let swiped = false;

  if (els.card) {
    els.card.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      swiped = false;
    }, { passive: true });

    els.card.addEventListener("touchend", (e) => {
      if (!e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        swiped = true;
        if (dx < 0) nextCard();
        else prevCard();
      }
    }, { passive: true });

    els.card.addEventListener("click", (e) => {
      if (e.target.closest(".sl-audio-btn")) return;
      if (swiped) {
        swiped = false;
        return;
      }
      flipCard();
    });
  }

  if (els.cardAudioBtn) {
    els.cardAudioBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      playTermAudio(state.deckTerms[state.cardIndex], els.cardAudioBtn);
    });
  }

  if (els.backAudioBtn) {
    els.backAudioBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      playTermAudio(state.deckTerms[state.cardIndex], els.backAudioBtn);
    });
  }

  if (els.list) {
    els.list.addEventListener("click", (e) => {
      const audioBtn = e.target.closest("[data-audio-id]");
      if (audioBtn) {
        e.stopPropagation();
        const term = state.allTerms.find((t) => t.id === audioBtn.dataset.audioId);
        playTermAudio(term, audioBtn);
        return;
      }
      const expandBtn = e.target.closest("[data-expand-id]");
      if (expandBtn) {
        toggleRowExpand(expandBtn.dataset.expandId);
      }
    });
  }

  els.tierPills.forEach((pill) => {
    pill.addEventListener("click", () => {
      state.tier = pill.dataset.tier;
      els.tierPills.forEach((p) => p.classList.toggle("is-active", p === pill));
      applyFilters();
    });
  });

  els.domainChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      state.domain = chip.dataset.domain;
      els.domainChips.forEach((c) => c.classList.toggle("is-active", c === chip));
      applyFilters();
    });
  });

  if (els.search) {
    els.search.addEventListener("input", (e) => {
      state.query = e.target.value.trim();
      applyFilters();
    });
  }

  if (els.resetBtn) {
    els.resetBtn.addEventListener("click", () => {
      state.tier = "core";
      state.domain = "all";
      state.query = "";
      if (els.search) els.search.value = "";
      els.tierPills.forEach((p) => p.classList.toggle("is-active", p.dataset.tier === "core"));
      els.domainChips.forEach((c) => c.classList.toggle("is-active", c.dataset.domain === "all"));
      applyFilters();
    });
  }

  if (els.openDeckBtn) els.openDeckBtn.addEventListener("click", openDeck);
  if (els.closeDeckBtn) els.closeDeckBtn.addEventListener("click", closeDeck);
  if (els.deckTierSelect) els.deckTierSelect.addEventListener("change", (e) => updateDeckScope(e.target.value));
  if (els.shuffleBtn) els.shuffleBtn.addEventListener("click", shuffleDeck);
  if (els.fullscreenBtn) els.fullscreenBtn.addEventListener("click", toggleFullscreen);
  if (els.flipBtn) els.flipBtn.addEventListener("click", flipCard);
  if (els.nextBtn) els.nextBtn.addEventListener("click", nextCard);
  if (els.prevBtn) els.prevBtn.addEventListener("click", prevCard);

  if (els.overlay) {
    els.overlay.addEventListener("click", (e) => {
      if (e.target === els.overlay) closeDeck();
    });
  }

  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && state.isFullscreen && els.overlay) {
      state.isFullscreen = false;
      els.overlay.classList.remove("is-fullscreen");
      if (els.fullscreenBtn) els.fullscreenBtn.textContent = "Full Screen";
    }
  });

  document.addEventListener("keydown", (e) => {
    if (!els.overlay || els.overlay.classList.contains("hidden")) return;
    if (e.key === "Escape") closeDeck();
    else if (e.key === " " || e.key === "Enter") {
      if (
        document.activeElement !== els.closeDeckBtn &&
        document.activeElement !== els.deckTierSelect &&
        !document.activeElement.classList.contains("sl-audio-btn")
      ) {
        e.preventDefault();
        flipCard();
      }
    } else if (e.key === "ArrowRight") nextCard();
    else if (e.key === "ArrowLeft") prevCard();
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (els.nativeInstallBox) els.nativeInstallBox.classList.remove("hidden");
  });

  if (els.installBtn && els.installModal) {
    els.installBtn.addEventListener("click", () => {
      els.installModal.showModal();
    });
  }

  if (els.installCloseBtn && els.installModal) {
    els.installCloseBtn.addEventListener("click", () => {
      els.installModal.close();
    });
  }

  if (els.nativeInstallTrigger) {
    els.nativeInstallTrigger.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      if (els.nativeInstallBox) els.nativeInstallBox.classList.add("hidden");
      if (els.installModal) els.installModal.close();
    });
  }

  fetch(DATA_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then((data) => {
      state.allTerms = Array.isArray(data.terms) ? data.terms : [];
      applyFilters();
      const params = new URLSearchParams(window.location.search);
      if (params.get("mode") === "flashcards") {
        openDeck();
      }
    })
    .catch((err) => {
      if (els.list) {
        els.list.innerHTML = `<div class="sl-empty"><p>Could not load lexicon data (${escapeHtml(err.message)}). If opening locally, serve via a local HTTP server or GitHub Pages.</p></div>`;
      }
    });
})();
