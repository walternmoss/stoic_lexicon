(() => {
  const DATA_URL = "./data/lexicon_data.json";

  const state = {
    allTerms: [],
    filteredTerms: [],
    deckTerms: [],
    tier: "core",      // "core" | "all" | "expanded"
    domain: "all",     // "all" or specific domain
    query: "",
    showNuance: true,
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
    nuanceToggle: document.getElementById("sl-show-nuance-toggle"),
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

  function applyFilters() {
    state.filteredTerms = state.allTerms.filter((t) => matchesFilters(t));
    els.deckCount.textContent = state.filteredTerms.length;
    const scopeLabel =
      state.tier === "core"
        ? "Core"
        : state.tier === "expanded"
        ? "Expanded"
        : "Core + Expanded";
    els.resultsSummary.textContent = `Showing ${state.filteredTerms.length} ${scopeLabel} term${
      state.filteredTerms.length === 1 ? "" : "s"
    }`;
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
        const tierBadgeClass =
          term.tier === "core" ? "sl-badge sl-badge-core" : "sl-badge sl-badge-expanded";
        const tierLabel = term.tier === "core" ? "Core" : "Expanded";
        const extraBlock = state.showNuance
          ? `<div class="sl-entry-extra">
              <p><strong>Literal:</strong> ${escapeHtml(term.literal)} &middot; <em>${escapeHtml(term.pronunciation)}</em></p>
              <p><strong>Stoic Nuance:</strong> ${escapeHtml(term.nuance)}</p>
              <button type="button" class="sl-audio-btn sl-entry-audio-btn" data-audio-id="${escapeHtml(term.id)}">
                <span aria-hidden="true">&#9654;</span> Pronounce
              </button>
            </div>`
          : "";

        return `
          <article class="sl-entry">
            <div class="sl-entry-head">
              <div>
                <h2 class="sl-entry-translit">${escapeHtml(term.transliteration)}</h2>
                <div class="sl-entry-greek">${escapeHtml(term.greek)}</div>
              </div>
              <div class="sl-entry-badges">
                <span class="${tierBadgeClass}">${tierLabel}</span>
                <span class="sl-badge">${escapeHtml(term.domain)}</span>
              </div>
            </div>
            <p class="sl-entry-def">${escapeHtml(term.fullDef)}</p>
            ${extraBlock}
          </article>
        `;
      })
      .join("");
  }

  // Flashcard Deck Logic
  function openDeck() {
    els.deckTierSelect.value = state.tier;
    state.deckTerms = state.filteredTerms.length
      ? [...state.filteredTerms]
      : state.allTerms.filter((t) => t.tier === "core");
    state.cardIndex = 0;
    state.isFlipped = false;
    renderCard();
    els.overlay.classList.remove("hidden");
    document.body.style.overflow = "hidden";
    els.card.focus();
  }

  function closeDeck() {
    stopAudio();
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    state.isFullscreen = false;
    els.overlay.classList.remove("is-fullscreen");
    els.fullscreenBtn.textContent = "Full Screen";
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
      : state.allTerms.filter((t) => (newTier === "all" ? true : t.tier === newTier));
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
    if (!state.deckTerms.length) return;
    const term = state.deckTerms[state.cardIndex];
    els.card.classList.toggle("is-flipped", state.isFlipped);
    els.cardCounter.textContent = `${state.cardIndex + 1} / ${state.deckTerms.length}`;
    els.cardDomain.textContent = term.domain;
    els.cardTier.textContent = term.tier === "core" ? "Core" : "Expanded";
    els.cardTier.className =
      term.tier === "core" ? "sl-badge sl-badge-core" : "sl-badge sl-badge-expanded";

    // Front: Transliteration primary, Greek/Latin label below
    els.cardTranslit.textContent = term.transliteration;
    els.cardGreek.textContent = term.greek;

    // Back: Header + concise Stoic definition
    els.backTranslit.textContent = term.transliteration;
    els.backGreek.textContent = term.greek;
    els.cardDef.textContent = term.cardDef;
  }

  function flipCard() {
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
    const wantsFullscreen = !state.isFullscreen;
    state.isFullscreen = wantsFullscreen;
    els.overlay.classList.toggle("is-fullscreen", wantsFullscreen);
    els.fullscreenBtn.textContent = wantsFullscreen ? "Exit Full Screen" : "Full Screen";

    if (wantsFullscreen && els.shell.requestFullscreen && !document.fullscreenElement) {
      els.shell.requestFullscreen().catch(() => {});
    } else if (!wantsFullscreen && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  }

  // Touch swipe handling for phone navigation
  let touchStartX = 0;
  let touchStartY = 0;
  let swiped = false;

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

  // Audio button listeners (prevent card flip when tapping Pronounce)
  els.cardAudioBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    playTermAudio(state.deckTerms[state.cardIndex], els.cardAudioBtn);
  });

  els.backAudioBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    playTermAudio(state.deckTerms[state.cardIndex], els.backAudioBtn);
  });

  els.list.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-audio-id]");
    if (!btn) return;
    const term = state.allTerms.find((t) => t.id === btn.dataset.audioId);
    playTermAudio(term, btn);
  });

  // Filter & navigation bindings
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

  els.search.addEventListener("input", (e) => {
    state.query = e.target.value.trim();
    applyFilters();
  });

  els.nuanceToggle.addEventListener("change", (e) => {
    state.showNuance = e.target.checked;
    renderLexicon();
  });

  els.resetBtn.addEventListener("click", () => {
    state.tier = "core";
    state.domain = "all";
    state.query = "";
    els.search.value = "";
    els.tierPills.forEach((p) => p.classList.toggle("is-active", p.dataset.tier === "core"));
    els.domainChips.forEach((c) => c.classList.toggle("is-active", c.dataset.domain === "all"));
    applyFilters();
  });

  els.openDeckBtn.addEventListener("click", openDeck);
  els.closeDeckBtn.addEventListener("click", closeDeck);
  els.deckTierSelect.addEventListener("change", (e) => updateDeckScope(e.target.value));
  els.shuffleBtn.addEventListener("click", shuffleDeck);
  els.fullscreenBtn.addEventListener("click", toggleFullscreen);
  els.flipBtn.addEventListener("click", flipCard);
  els.nextBtn.addEventListener("click", nextCard);
  els.prevBtn.addEventListener("click", prevCard);

  els.overlay.addEventListener("click", (e) => {
    if (e.target === els.overlay) closeDeck();
  });

  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && state.isFullscreen) {
      state.isFullscreen = false;
      els.overlay.classList.remove("is-fullscreen");
      els.fullscreenBtn.textContent = "Full Screen";
    }
  });

  document.addEventListener("keydown", (e) => {
    if (els.overlay.classList.contains("hidden")) return;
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

  // PWA Service Worker & Install Prompt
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
      els.nativeInstallBox.classList.add("hidden");
      els.installModal.close();
    });
  }

  // Load data & auto-open flashcards when launched from installed PWA icon (?mode=flashcards)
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
      els.list.innerHTML = `<div class="sl-empty"><p>Could not load lexicon data (${escapeHtml(err.message)}). If opening locally, serve via a local HTTP server or GitHub Pages.</p></div>`;
    });
})();
