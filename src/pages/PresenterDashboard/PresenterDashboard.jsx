import React, { useState, useEffect, useCallback, useMemo } from "react";
import { parseBibleXML } from "../../utils/bibleParser";
import { ref, set } from "firebase/database";
import { db } from "../../services/firebase";
import "./PresenterDashboard.css";

const MAX_CHARS_PER_SLIDE = 140; // Lower this number for even larger text on the TV

const splitIntoBalancedParts = (text, numParts) => {
  if (!text || numParts <= 1) return [text || ""];

  const clean = text.replace(/\s+/g, " ").trim();
  const parts = [];
  let start = 0;

  for (let i = 1; i < numParts; i++) {
    const target = Math.floor((clean.length * i) / numParts);
    const windowStart = Math.max(start + 15, target - 30);
    const windowEnd = Math.min(clean.length - 15, target + 30);
    const slice = clean.slice(windowStart, windowEnd);

    // Prefer splitting at punctuation (। . ; ,), otherwise nearest space
    const punctMatch = slice.match(/[।.;,]\s/);
    let splitAt = -1;

    if (punctMatch) {
      splitAt = windowStart + punctMatch.index + 1;
    } else {
      const spaceAfter = clean.indexOf(" ", target);
      const spaceBefore = clean.lastIndexOf(" ", target);
      if (spaceAfter !== -1 && (spaceBefore <= start || spaceAfter - target <= target - spaceBefore)) {
        splitAt = spaceAfter;
      } else if (spaceBefore > start) {
        splitAt = spaceBefore;
      } else {
        splitAt = target;
      }
    }

    parts.push(clean.slice(start, splitAt).trim());
    start = splitAt;
  }

  parts.push(clean.slice(start).trim());
  return parts;
};

const PresenterDashboard = () => {
  const [bibles, setBibles] = useState({});
  const [isLoading, setIsLoading] = useState(true);

  // Mobile Menu State
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Navigation State
  const [activeBookId, setActiveBookId] = useState("1");
  const [activeChapterId, setActiveChapterId] = useState("1");
  const [selectedVerseIndex, setSelectedVerseIndex] = useState(-1);
  const [versePartIndex, setVersePartIndex] = useState(0);

  // UI State
  const [versionA, setVersionA] = useState("HIN");
  const [versionB, setVersionB] = useState("KJV");
  const [indexVersion, setIndexVersion] = useState("KJV");
  const [searchQuery, setSearchQuery] = useState("");

  const [pinnedVerses, setPinnedVerses] = useState([]);

  // Verse History State
  const [searchHistory, setSearchHistory] = useState([]);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  // Reset split part index whenever verse/chapter/book changes
  useEffect(() => {
    setVersePartIndex(0);
  }, [selectedVerseIndex, activeBookId, activeChapterId]);

  // Blank BOTH Firebase nodes on mount
  useEffect(() => {
    const blankPayload = {
      title: "Blank",
      body1: "Blank",
      body2: "",
      type: "bible"
    };
    set(ref(db, "live_presentation"), blankPayload).catch(console.error);
    set(ref(db, "live_presentation_split"), blankPayload).catch(console.error);
  }, []);

  useEffect(() => {
    const loadBibles = async () => {
      setIsLoading(true);
      try {
        const baseUrl = process.env.PUBLIC_URL || "";
        const versionRes = await fetch(`${baseUrl}/bibles/version.json`);
        const versionData = versionRes.ok ? await versionRes.json() : { version: [] };

        const loadedBibles = {};

        try {
          const resKjv = await fetch(`${baseUrl}/bibles/kjv.xml`);
          if (resKjv.ok) {
            const xml = await resKjv.text();
            const bookNames = versionData.version.find((v) => v.name === "English (KJV)")?.booknames || [];
            loadedBibles["KJV"] = { id: "KJV", name: "English (KJV)", data: parseBibleXML(xml, bookNames) };
          }
        } catch (e) { console.error("KJV Load Error:", e); }

        try {
          const resHin = await fetch(`${baseUrl}/bibles/hindiov.xml`);
          if (resHin.ok) {
            const xml = await resHin.text();
            const bookNames = versionData.version.find((v) => v.name === "New Bible")?.booknames || [];
            loadedBibles["HIN"] = { id: "HIN", name: "Hindi (BSI/OV)", data: parseBibleXML(xml, bookNames) };
          }
        } catch (e) { console.error("Hindi Load Error:", e); }

        try {
          const resMal = await fetch(`${baseUrl}/bibles/malyalam_bible.xml`);
          if (resMal.ok) {
            const xml = await resMal.text();
            const bookNames = versionData.version.find((v) => v.name === "Malayalam")?.booknames || [];
            loadedBibles["MAL"] = { id: "MAL", name: "Malayalam", data: parseBibleXML(xml, bookNames) };
          }
        } catch (e) { console.error("Malayalam Load Error:", e); }

        try {
          const resMar = await fetch(`${baseUrl}/bibles/marathi_bible.xml`);
          if (resMar.ok) {
            const xml = await resMar.text();
            const bookNames = versionData.version.find((v) => v.name === "Marathi")?.booknames || [];
            loadedBibles["MAR"] = { id: "MAR", name: "Marathi", data: parseBibleXML(xml, bookNames) };
          }
        } catch (e) { console.error("Marathi Load Error:", e); }

        try {
          const resNiv = await fetch(`${baseUrl}/bibles/english_niv.xml`);
          if (resNiv.ok) {
            const xml = await resNiv.text();
            const bookNames = versionData.version.find((v) => v.name === "English (NIV)")?.booknames || [];
            loadedBibles["NIV"] = { id: "NIV", name: "English (NIV)", data: parseBibleXML(xml, bookNames) };
          }
        } catch (e) { console.error("NIV Load Error:", e); }

        setBibles(loadedBibles);
      } catch (error) {
        console.error("Master Load Error:", error);
      } finally {
        setIsLoading(false);
      }
    };

    loadBibles();
  }, []);

  const activeChapterDataA = useMemo(() => {
    return bibles[versionA]?.data?.[activeBookId]?.chapters?.[activeChapterId] || [];
  }, [bibles, versionA, activeBookId, activeChapterId]);

  const activeChapterDataB = bibles[versionB]?.data?.[activeBookId]?.chapters?.[activeChapterId] || [];

  const getBilingualBookName = useCallback((bookId) => {
    const nameA = bibles[versionA]?.data?.[bookId]?.name;
    const nameB = versionB !== "NONE" ? bibles[versionB]?.data?.[bookId]?.name : null;

    if (nameA && nameB && nameA !== nameB) {
      return `${nameA} (${nameB})`;
    }
    return nameA || "Unknown";
  }, [bibles, versionA, versionB]);

  // Current selected verse & split parts (declared BEFORE keyboard handlers)
  const currentItemA = activeChapterDataA[selectedVerseIndex];
  const currentItemB = versionB !== "NONE" && currentItemA
    ? activeChapterDataB.find((v) => v.id === currentItemA.id && v.type === currentItemA.type)
    : null;

  const { partsA, partsB, totalParts } = useMemo(() => {
    if (!currentItemA || currentItemA.type !== "verse") {
      return {
        partsA: [currentItemA?.text || ""],
        partsB: [currentItemB?.text || ""],
        totalParts: 1
      };
    }

    const lenA = (currentItemA.text || "").length;
    const lenB = (currentItemB?.text || "").length;
    const count = Math.max(1, Math.ceil(Math.max(lenA, lenB) / MAX_CHARS_PER_SLIDE));

    return {
      partsA: splitIntoBalancedParts(currentItemA.text || "", count),
      partsB: currentItemB ? splitIntoBalancedParts(currentItemB.text || "", count) : [],
      totalParts: count
    };
  }, [currentItemA, currentItemB]);

  useEffect(() => {
    if (selectedVerseIndex === -1) return;
    const selectedEl = document.getElementById(`verse-card-${selectedVerseIndex}`);
    if (selectedEl) {
      selectedEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [selectedVerseIndex, activeBookId, activeChapterId]);

  const goToNextVerse = useCallback(() => {
    setSelectedVerseIndex((prevIndex) => {
      let nextIndex = prevIndex === -1 ? 0 : prevIndex + 1;
      while (nextIndex < activeChapterDataA.length && activeChapterDataA[nextIndex].type === "caption") {
        nextIndex++;
      }
      return nextIndex < activeChapterDataA.length ? nextIndex : prevIndex;
    });
  }, [activeChapterDataA]);

  const goToPrevVerse = useCallback(() => {
    setSelectedVerseIndex((prevIndex) => {
      if (prevIndex === -1) return -1;
      let nextIndex = prevIndex - 1;
      while (nextIndex >= 0 && activeChapterDataA[nextIndex].type === "caption") {
        nextIndex--;
      }
      return nextIndex >= 0 ? nextIndex : prevIndex;
    });
  }, [activeChapterDataA]);

  const handleNextSplit = useCallback(() => {
    if (selectedVerseIndex === -1) {
      goToNextVerse();
      return;
    }
    if (versePartIndex < totalParts - 1) {
      setVersePartIndex((p) => p + 1);
    } else {
      // Reached last split -> jump to next complete verse
      goToNextVerse();
    }
  }, [selectedVerseIndex, versePartIndex, totalParts, goToNextVerse]);

  const handlePrevSplit = useCallback(() => {
    if (versePartIndex > 0) {
      setVersePartIndex((p) => p - 1);
    } else {
      // On first split -> jump to previous complete verse
      goToPrevVerse();
    }
  }, [versePartIndex, goToPrevVerse]);

  const handleKeyDown = useCallback(
    (e) => {
      if (
        e.target.tagName === "INPUT" ||
        e.target.tagName === "SELECT" ||
        e.target.tagName === "TEXTAREA"
      ) {
        return;
      }
      if (!activeChapterDataA.length) return;

      if (e.key === "ArrowRight") {
        goToNextVerse();
      } else if (e.key === "ArrowLeft") {
        goToPrevVerse();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        handleNextSplit();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        handlePrevSplit();
      }
    },
    [activeChapterDataA, goToNextVerse, goToPrevVerse, handleNextSplit, handlePrevSplit]
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  const handleBlankScreen = async () => {
    const blankPayload = {
      title: "Blank",
      body1: "Blank",
      body2: "",
      type: "bible"
    };
    try {
      await Promise.all([
        set(ref(db, "live_presentation"), blankPayload),
        set(ref(db, "live_presentation_split"), blankPayload)
      ]);
      setSelectedVerseIndex(-1);
      setVersePartIndex(0);
    } catch (error) {
      console.error("Firebase Blank Error:", error);
    }
  };

  const handleSearch = (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;

    const match = searchQuery.trim().match(/^(.*?)\s+(\d+)(?:\s+(\d+))?$/);

    if (!match) {
      alert("Please use the format: [Book] [Chapter] [Verse] (e.g., rev 11 1)");
      return;
    }

    const bookQuery = match[1].toLowerCase();
    const chapterQuery = match[2];
    const verseQuery = match[3] || "1";

    const searchBible = bibles["KJV"]?.data || bibles[versionA]?.data;
    if (!searchBible) return;

    let foundBookId = null;

    for (const [id, book] of Object.entries(searchBible)) {
      if (book.name.toLowerCase().startsWith(bookQuery)) {
        foundBookId = id;
        break;
      }
    }

    if (foundBookId) {
      const targetBibleA = bibles[versionA]?.data;
      const chapterDataA = targetBibleA?.[foundBookId]?.chapters?.[chapterQuery];

      if (chapterDataA) {
        const vIndex = chapterDataA.findIndex((v) => v.id === verseQuery && v.type === "verse");

        if (vIndex !== -1) {
          setActiveBookId(foundBookId);
          setActiveChapterId(chapterQuery);
          setSelectedVerseIndex(vIndex);
          setSearchQuery("");

          // Save to session history (max 10, newest first, no duplicates)
          const matchedVerse = chapterDataA[vIndex];
          const historyEntry = {
            bookId: foundBookId,
            chapterId: chapterQuery,
            verseIndex: vIndex,
            ref: `${getBilingualBookName(foundBookId)} ${chapterQuery}:${matchedVerse.id}`,
            preview: matchedVerse.text
          };

          setSearchHistory((prev) => {
            const filtered = prev.filter(
              (item) =>
                !(
                  item.bookId === historyEntry.bookId &&
                  item.chapterId === historyEntry.chapterId &&
                  item.verseIndex === historyEntry.verseIndex
                )
            );
            return [historyEntry, ...filtered].slice(0, 10);
          });

          // Remove focus from the search input so arrow keys immediately change verses
          if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
          }
        } else {
          alert(`Verse ${verseQuery} not found in Chapter ${chapterQuery}`);
        }
      } else {
        alert(`Chapter ${chapterQuery} not found.`);
      }
    } else {
      alert(`Book matching "${bookQuery}" not found.`);
    }
  };

  const isCurrentlyPinned = pinnedVerses.some(
    (v) => v.bookId === activeBookId && v.chapterId === activeChapterId && v.verseIndex === selectedVerseIndex
  );

  const handleTogglePin = () => {
    if (selectedVerseIndex === -1) return;

    if (isCurrentlyPinned) {
      setPinnedVerses((prev) => prev.filter(
        (v) => !(v.bookId === activeBookId && v.chapterId === activeChapterId && v.verseIndex === selectedVerseIndex)
      ));
    } else {
      const bilingualRef = currentItemA?.type === "verse"
        ? `${getBilingualBookName(activeBookId)} ${activeChapterId}:${currentItemA.id}`
        : currentItemA?.ref;

      setPinnedVerses((prev) => [...prev, {
        bookId: activeBookId,
        chapterId: activeChapterId,
        verseIndex: selectedVerseIndex,
        ref: bilingualRef
      }]);
    }
  };

  const handleVersionAChange = (newVersion) => {
    if (currentItemA) {
      const newChapterData =
        bibles[newVersion]?.data?.[activeBookId]?.chapters?.[activeChapterId] || [];

      let newIndex = newChapterData.findIndex(
        (v) => v.id === currentItemA.id && v.type === currentItemA.type
      );

      if (newIndex === -1 && currentItemA.type === "caption" && currentItemA.vref) {
        newIndex = newChapterData.findIndex(
          (v) => v.id === currentItemA.vref && v.type === "verse"
        );
      }

      setSelectedVerseIndex(newIndex);
    }

    setVersionA(newVersion);
  };

  // 1. FULL VERSE SYNC -> live_presentation (For /new and /splitView — NEVER triggers on Up/Down)
  useEffect(() => {
    if (!currentItemA) return;

    const syncFullToFirebase = async () => {
      try {
        let displayTitle = "Live Presentation";

        if (currentItemA.type === "verse") {
          displayTitle = `${getBilingualBookName(activeBookId)} ${activeChapterId}:${currentItemA.id}`;
        } else if (currentItemA.type === "caption") {
          displayTitle = `${getBilingualBookName(activeBookId)} ${activeChapterId} (Caption)`;
        } else if (currentItemA.ref) {
          displayTitle = currentItemA.ref;
        }

        await set(ref(db, "live_presentation"), {
          title: displayTitle,
          body1: currentItemA.text || "",
          body2: currentItemB ? (currentItemB.text || "") : "",
          type: "bible"
        });
      } catch (error) {
        console.error("Firebase Full Sync Error:", error);
      }
    };
    syncFullToFirebase();
  }, [currentItemA, currentItemB, activeBookId, activeChapterId, getBilingualBookName]);

  // 2. SPLIT VERSE SYNC -> live_presentation_split (For root `/` TV display — updates on Up/Down)
  useEffect(() => {
    if (!currentItemA) return;

    const syncSplitToFirebase = async () => {
      try {
        let displayTitle = "Live Presentation";
        const safeIndex = Math.min(versePartIndex, totalParts - 1);

        if (currentItemA.type === "verse") {
          const partSuffix = totalParts > 1 ? ` (${safeIndex + 1}/${totalParts})` : "";
          displayTitle = `${getBilingualBookName(activeBookId)} ${activeChapterId}:${currentItemA.id}${partSuffix}`;
        } else if (currentItemA.type === "caption") {
          displayTitle = `${getBilingualBookName(activeBookId)} ${activeChapterId} (Caption)`;
        } else if (currentItemA.ref) {
          displayTitle = currentItemA.ref;
        }

        await set(ref(db, "live_presentation_split"), {
          title: displayTitle,
          body1: partsA[safeIndex] || currentItemA.text || "",
          body2: currentItemB ? (partsB[safeIndex] || "") : "",
          type: "bible"
        });
      } catch (error) {
        console.error("Firebase Split Sync Error:", error);
      }
    };
    syncSplitToFirebase();
  }, [currentItemA, currentItemB, activeBookId, activeChapterId, getBilingualBookName, partsA, partsB, totalParts, versePartIndex]);

  if (isLoading || Object.keys(bibles).length === 0) {
    return (
      <div className="presenter-theme dashboard-container flex items-center justify-center">
        <div className="text-2xl font-bold text-[#0ab7ea] animate-pulse">
          Loading Bible Databases...
        </div>
      </div>
    );
  }

  const previewTitle = currentItemA
    ? (currentItemA.type === "verse"
        ? `${getBilingualBookName(activeBookId)} ${activeChapterId}:${currentItemA.id}`
        : `${getBilingualBookName(activeBookId)} ${activeChapterId} (Caption)`)
    : `Browsing: ${getBilingualBookName(activeBookId)} Chapter ${activeChapterId}`;

  return (
    <div className="presenter-theme dashboard-container">
      {/* Background Overlay for Mobile Menu */}
      <div
        className={`sidebar-overlay ${isMobileMenuOpen ? "open" : ""}`}
        onClick={() => setIsMobileMenuOpen(false)}
      ></div>

      <header className="top-navbar">
        <div className="navbar-left">
          <button className="mobile-menu-btn" onClick={() => setIsMobileMenuOpen(true)}>
            <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <line x1="3" y1="12" x2="21" y2="12"></line>
              <line x1="3" y1="6" x2="21" y2="6"></line>
              <line x1="3" y1="18" x2="21" y2="18"></line>
            </svg>
          </button>
          <div className="brand-title">Verse Controller</div>
        </div>

        <form onSubmit={handleSearch} className="search-form">
          <input
            type="text"
            placeholder="Shortcut search (e.g., rev 11 1)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="search-input"
          />
        </form>

        <div className="header-actions">
          {/* History Button & Floating Window */}
          <div className="history-wrapper">
            <button
              onClick={() => setIsHistoryOpen((prev) => !prev)}
              className={`btn-pin ${isHistoryOpen ? "active-history" : ""}`}
              style={{ whiteSpace: "nowrap" }}
              title="Last 10 Searched Verses"
            >
              <svg className="icon-pin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
              <span className="hide-on-mobile">
                History{searchHistory.length > 0 ? ` (${searchHistory.length})` : ""}
              </span>
            </button>

            {isHistoryOpen && (
              <div className="history-floating-window">
                <div className="history-window-header">
                  <span>Recent Searches (Last 10)</span>
                  <div className="history-header-controls">
                    {searchHistory.length > 0 && (
                      <button
                        className="history-clear-btn"
                        onClick={() => setSearchHistory([])}
                      >
                        Clear
                      </button>
                    )}
                    <button
                      className="history-close-btn"
                      onClick={() => setIsHistoryOpen(false)}
                    >
                      ✕
                    </button>
                  </div>
                </div>

                <div className="history-list">
                  {searchHistory.length === 0 ? (
                    <div className="history-empty">No searched verses yet.</div>
                  ) : (
                    searchHistory.map((item) => (
                      <button
                        key={`${item.bookId}-${item.chapterId}-${item.verseIndex}`}
                        className="history-item-btn"
                        onClick={() => {
                          setActiveBookId(item.bookId);
                          setActiveChapterId(item.chapterId);
                          setSelectedVerseIndex(item.verseIndex);
                          setIsHistoryOpen(false);
                        }}
                      >
                        <span className="history-item-ref">{item.ref}</span>
                        <span className="history-item-preview">{item.preview}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {pinnedVerses.length > 0 && (
            <div className="pinned-verses-scroll">
              {pinnedVerses.map((pv) => {
                const isActivePin = pv.bookId === activeBookId && pv.chapterId === activeChapterId && pv.verseIndex === selectedVerseIndex;
                return (
                  <button
                    key={`${pv.bookId}-${pv.chapterId}-${pv.verseIndex}`}
                    className="btn-pin"
                    style={{
                      backgroundColor: isActivePin ? "var(--accent-blue)" : "var(--accent-blue-transparent)",
                      borderColor: "var(--accent-blue)",
                      color: isActivePin ? "#ffffff" : "var(--accent-blue)",
                      whiteSpace: "nowrap"
                    }}
                    onClick={() => {
                      setActiveBookId(pv.bookId);
                      setActiveChapterId(pv.chapterId);
                      setSelectedVerseIndex(pv.verseIndex);
                    }}
                  >
                    {pv.ref}
                  </button>
                );
              })}
            </div>
          )}

          <button onClick={handleTogglePin} className="btn-pin" style={{ whiteSpace: "nowrap", opacity: selectedVerseIndex === -1 ? 0.5 : 1 }}>
            <svg className="icon-pin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"></path>
            </svg>
            <span className="hide-on-mobile">{isCurrentlyPinned ? "Unpin" : "Pin"}</span>
          </button>
          <button onClick={handleBlankScreen} className="btn-blank">
            BLANK
          </button>
        </div>
      </header>

      <div className="main-layout">
        <aside className={`sidebar-index ${isMobileMenuOpen ? "open" : ""}`}>
          <div className="sidebar-nav-header">
            <select
              value={indexVersion}
              onChange={(e) => {
                setIndexVersion(e.target.value);
                e.target.blur();
              }}
              className="nav-select"
            >
              {Object.values(bibles).map((b) => (
                <option key={b.id} value={b.id}>
                  Index: {b.name}
                </option>
              ))}
            </select>

            <select
              value={activeBookId}
              onChange={(e) => {
                setActiveBookId(e.target.value);
                setActiveChapterId("1");
                setSelectedVerseIndex(-1);
                e.target.blur();
              }}
              className="nav-select"
            >
              {Object.keys(bibles[versionA]?.data || {}).map((id) => {
                const bookName = bibles[indexVersion]?.data?.[id]?.name || bibles[versionA]?.data?.[id]?.name;
                return (
                  <option key={id} value={id}>
                    {bookName}
                  </option>
                );
              })}
            </select>

            <select
              value={activeChapterId}
              onChange={(e) => {
                setActiveChapterId(e.target.value);
                setSelectedVerseIndex(-1);
                e.target.blur();
              }}
              className="nav-select"
            >
              {Object.keys(bibles[versionA]?.data?.[activeBookId]?.chapters || {}).map((id) => (
                <option key={id} value={id}>
                  Chapter {id}
                </option>
              ))}
            </select>
          </div>

          <div className="verse-list">
            {activeChapterDataA.map((item, index) => {
              const indexItem = indexVersion === versionA
                ? item
                : bibles[indexVersion]?.data?.[activeBookId]?.chapters?.[activeChapterId]?.find(
                    (v) => v.id === item.id && v.type === item.type
                  );

              const displayText = indexItem ? indexItem.text : (item.text || "...");

              return (
                <button
                  key={`${activeBookId}-${activeChapterId}-${item.type}-${item.id}-${index}`}
                  onClick={() => {
                    setSelectedVerseIndex(index);
                    setIsMobileMenuOpen(false);
                  }}
                  className={`verse-btn ${selectedVerseIndex === index ? "active" : ""}`}
                  style={item.type === "caption" ? { fontStyle: "italic", opacity: 0.8 } : {}}
                >
                  <span className="verse-id">
                    {item.type === "verse" ? `v${item.id}` : "Cap"}
                  </span>
                  <span className="verse-preview">{displayText}</span>
                </button>
              );
            })}
          </div>

          {/* Bottom-Left Split Verse Preview & Up/Down Controls */}
          <div className="split-preview-panel">
            <div className="split-preview-header">
              <span>
                Split Preview {selectedVerseIndex !== -1 ? `(${Math.min(versePartIndex, totalParts - 1) + 1}/${totalParts})` : ""}
              </span>
              <div className="split-controls">
                <button
                  type="button"
                  className="split-nav-btn"
                  onClick={handlePrevSplit}
                  disabled={selectedVerseIndex === -1}
                  title="Previous Split (Arrow Up)"
                >
                  ▲
                </button>
                <button
                  type="button"
                  className="split-nav-btn"
                  onClick={handleNextSplit}
                  title="Next Split / Next Verse (Arrow Down)"
                >
                  ▼
                </button>
              </div>
            </div>

            <div className="split-parts-list">
              {selectedVerseIndex === -1 ? (
                <div className="split-empty">Select a verse to preview splits</div>
              ) : (
                partsA.map((partText, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className={`split-part-card ${versePartIndex === idx ? "active" : ""}`}
                    onClick={() => setVersePartIndex(idx)}
                  >
                    <span className="split-part-badge">Part {idx + 1}</span>
                    <span className="split-part-text">{partText}</span>
                    {partsB[idx] && (
                      <span className="split-part-subtext">{partsB[idx]}</span>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </aside>

        <main className="preview-area">
          <div className="preview-header">
            <h2>
              Live Preview: <span>{previewTitle}</span>
            </h2>
          </div>

          <div className="dropdown-container">
            <select
              value={versionA}
              onChange={(e) => {
                handleVersionAChange(e.target.value);
                e.target.blur();
              }}
              className="version-select"
            >
              {Object.values(bibles).map((b) => (
                <option key={b.id} value={b.id}>
                  Translation A ({b.name})
                </option>
              ))}
            </select>
            <select
              value={versionB}
              onChange={(e) => {
                setVersionB(e.target.value);
                e.target.blur();
              }}
              className="version-select"
            >
              <option value="NONE">None</option>
              {Object.values(bibles).map((b) => (
                <option key={b.id} value={b.id}>
                  Translation B ({b.name})
                </option>
              ))}
            </select>
          </div>

          <div className={`verses-grid ${versionB === "NONE" ? "single-column" : ""}`}>
            {activeChapterDataA.map((itemA, index) => {
              const itemB = versionB !== "NONE"
                ? activeChapterDataB.find((v) => v.id === itemA.id && v.type === itemA.type)
                : null;
              const isSelected = selectedVerseIndex === index;

              return (
                <React.Fragment key={`${activeBookId}-${activeChapterId}-${itemA.type}-${itemA.id}-${index}`}>
                  <div
                    id={versionB === "NONE" ? `verse-card-${index}` : undefined}
                    className={`verse-card ${isSelected ? "selected" : ""}`}
                    onClick={() => setSelectedVerseIndex(index)}
                  >
                    <div
                      className="verse-text"
                      style={itemA.type === "caption" ? { color: "#0ab7ea", fontWeight: "bold" } : {}}
                    >
                      {itemA.type === "verse" && <sup className="verse-number">{itemA.id}</sup>}
                      {itemA.text}
                    </div>
                  </div>

                  {versionB !== "NONE" && (
                    <div
                      id={`verse-card-${index}`}
                      className={`verse-card ${isSelected ? "selected" : ""}`}
                      onClick={() => setSelectedVerseIndex(index)}
                    >
                      {itemB ? (
                        <div
                          className="verse-text"
                          style={itemB.type === "caption" ? { color: "#0ab7ea", fontWeight: "bold" } : {}}
                        >
                          {itemB.type === "verse" && <sup className="verse-number">{itemB.id}</sup>}
                          {itemB.text}
                        </div>
                      ) : (
                        <div className="verse-text" style={{ fontStyle: "italic", opacity: 0.5 }}>
                          No matching text
                        </div>
                      )}
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </main>
      </div>
    </div>
  );
};

export default PresenterDashboard;