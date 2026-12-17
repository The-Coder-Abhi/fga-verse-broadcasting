import { useState, useEffect, useMemo, useCallback } from 'react';
import { db } from '../../services/firebase';
import { ref as dbRef, onValue } from 'firebase/database';
import { parseBibleXML } from '../../utils/bibleParser';
import './StageView.css';
import Footer from '../../component/Footer/Footer';
import useFitText from '../../hooks/useFitText';
import useFirebaseDisconnect from '../../hooks/useFirebaseDisconnect';
import Splash from '../../component/Splash/Splash';

const StageView = ({ themeClass = "" }) => {
  const [presentation, setPresentation] = useState({
    title: "Connecting...",
    body1: "",
    body2: "",
    type: "standby"
  });

  // Local Bible Databases & Viewer Controls (Never writes to Firebase)
  const [bibles, setBibles] = useState({});
  const [localVersionA, setLocalVersionA] = useState("LIVE"); // "LIVE" uses Firebase text directly
  const [localVersionB, setLocalVersionB] = useState("LIVE");

  // Local Navigation State (matched from Firebase title, overridable by viewer)
  const [navState, setNavState] = useState({
    bookId: null,
    chapterId: null,
    verseIndex: -1,
    isLocalOverride: false
  });

  const isBlank = presentation.body1 === "Blank";

  // Community Notes (Prayer Requests & Testimonies)
  const [notes, setNotes] = useState([]);
  const [isNotesOpen, setIsNotesOpen] = useState(false);
  const [selectedNote, setSelectedNote] = useState(null);

  const closeNotesModal = () => {
    setIsNotesOpen(false);
    setSelectedNote(null);
  };

  useEffect(() => {
    const notesRef = dbRef(db, 'community_notes');
    const unsubscribe = onValue(notesRef, (snapshot) => {
      const data = snapshot.val();
      if (!data) {
        setNotes([]);
        return;
      }

      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const list = Object.values(data).filter((item) => item.timestamp >= sevenDaysAgo);

      // Sort: Prayer Requests first, then Testimonies (newest first within each group)
      list.sort((a, b) => {
        const aIsPrayer = a.type?.toLowerCase().includes('prayer') ? 0 : 1;
        const bIsPrayer = b.type?.toLowerCase().includes('prayer') ? 0 : 1;
        if (aIsPrayer !== bIsPrayer) return aIsPrayer - bIsPrayer;
        return (b.timestamp || 0) - (a.timestamp || 0);
      });

      setNotes(list);
    });

    return () => unsubscribe();
  }, []);

  // Auto-disconnection hook
  useFirebaseDisconnect(db);

  // 1. Load local Bible XMLs once for local version switching & prev/next lookup
  useEffect(() => {
    const loadBibles = async () => {
      try {
        const baseUrl = process.env.PUBLIC_URL || "";
        const versionRes = await fetch(`${baseUrl}/bibles/version.json`);
        const versionData = versionRes.ok ? await versionRes.json() : { version: [] };

        const sources = [
          { key: "KJV", file: "kjv.xml", jsonName: "English (KJV)", label: "English (KJV)" },
          { key: "HIN", file: "hindiov.xml", jsonName: "New Bible", label: "Hindi (BSI/OV)" },
          { key: "MAL", file: "malyalam_bible.xml", jsonName: "Malayalam", label: "Malayalam" },
          { key: "MAR", file: "marathi_bible.xml", jsonName: "Marathi", label: "Marathi" },
          { key: "NIV", file: "english_niv.xml", jsonName: "English (NIV)", label: "English (NIV)" }
        ];

        const loaded = {};
        await Promise.all(
          sources.map(async (src) => {
            try {
              const res = await fetch(`${baseUrl}/bibles/${src.file}`);
              if (res.ok) {
                const xml = await res.text();
                const bookNames = versionData.version.find((v) => v.name === src.jsonName)?.booknames || [];
                loaded[src.key] = { id: src.key, name: src.label, data: parseBibleXML(xml, bookNames) };
              }
            } catch (e) {
              console.error(`${src.key} Load Error:`, e);
            }
          })
        );

        setBibles(loaded);
      } catch (error) {
        console.error("StageView Bible Load Error:", error);
      }
    };

    loadBibles();
  }, []);

  // 2. Listen to Firebase live_presentation
  useEffect(() => {
    const presentationRef = dbRef(db, 'live_presentation');

    const unsubscribe = onValue(presentationRef, (snapshot) => {
      const data = snapshot.val();
      if (data) {
        if (data.body1 === "Blank") {
          return;
        }
        setPresentation({
          title: data.title || "",
          body1: data.body1 || "",
          body2: data.body2 || "",
          type: data.type || "live"
        });
      }
    }, (error) => {
      console.error("Firebase Connection/Quota Error:", error);
      setPresentation({
        title: "Screen Full",
        body1: "We have reached our maximum viewer limit for today.",
        body2: "Please try refreshing in a few minutes!",
        type: "error"
      });
    });

    return () => unsubscribe();
  }, []);

  // Helper: Resolve Book ID, Chapter, and Verse Index from Firebase title (e.g., "भजन संहिता (Psalm) 12:1")
  const resolveReferenceFromTitle = useCallback((title, loadedBibles) => {
    if (!title || Object.keys(loadedBibles).length === 0) return null;

    const match = title.trim().match(/^(.*?)\s+(\d+):(\d+)$/);
    if (!match) return null;

    const rawBookPart = match[1].trim();
    const chapterId = match[2];
    const verseId = match[3];

    // Extract both outer name and parenthetical name if bilingual: "उत्पत्ति (Genesis)" -> ["उत्पत्ति", "Genesis"]
    const parenMatch = rawBookPart.match(/^(.*?)\s*\((.*?)\)$/);
    const candidateNames = parenMatch
      ? [parenMatch[2].trim().toLowerCase(), parenMatch[1].trim().toLowerCase()]
      : [rawBookPart.toLowerCase()];

    let foundBookId = null;
    for (const bible of Object.values(loadedBibles)) {
      for (const [bId, bookObj] of Object.entries(bible.data || {})) {
        if (candidateNames.includes(bookObj.name.toLowerCase())) {
          foundBookId = bId;
          break;
        }
      }
      if (foundBookId) break;
    }

    if (!foundBookId) return null;

    // Use the active local version (or fallback to HIN/KJV) to get the verse-only list
    const refKey = (localVersionA !== "LIVE" && loadedBibles[localVersionA])
      ? localVersionA
      : (loadedBibles["HIN"] ? "HIN" : Object.keys(loadedBibles)[0]);

    const versesOnly = (loadedBibles[refKey]?.data?.[foundBookId]?.chapters?.[chapterId] || [])
      .filter((item) => item.type === "verse");

    const verseIndex = versesOnly.findIndex((v) => v.id === verseId);
    if (verseIndex === -1) return null;

    return { bookId: foundBookId, chapterId, verseIndex };
  }, [localVersionA]);

  // 3. Snap local navigation back to Live whenever Firebase pushes a new verse
  useEffect(() => {
    if (presentation.type !== "bible") {
      setNavState({ bookId: null, chapterId: null, verseIndex: -1, isLocalOverride: false });
      return;
    }

    const resolved = resolveReferenceFromTitle(presentation.title, bibles);
    if (resolved) {
      setNavState({ ...resolved, isLocalOverride: false });
    } else {
      setNavState({ bookId: null, chapterId: null, verseIndex: -1, isLocalOverride: false });
    }
  }, [presentation.title, presentation.type, bibles, resolveReferenceFromTitle]);

  // Determine which Bible keys to use for A and B
  const effectiveKeyA = localVersionA !== "LIVE"
    ? localVersionA
    : (bibles["HIN"] ? "HIN" : Object.keys(bibles)[0]);

  const effectiveKeyB = localVersionB !== "LIVE"
    ? localVersionB
    : (bibles["KJV"] ? "KJV" : null);

  // Verses-only arrays for the active chapter
  const chapterVersesA = useMemo(() => {
    if (!navState.bookId || !navState.chapterId || !effectiveKeyA) return [];
    return (bibles[effectiveKeyA]?.data?.[navState.bookId]?.chapters?.[navState.chapterId] || [])
      .filter((item) => item.type === "verse");
  }, [bibles, effectiveKeyA, navState.bookId, navState.chapterId]);

  const chapterVersesB = useMemo(() => {
    if (!navState.bookId || !navState.chapterId || !effectiveKeyB || localVersionB === "NONE") return [];
    return (bibles[effectiveKeyB]?.data?.[navState.bookId]?.chapters?.[navState.chapterId] || [])
      .filter((item) => item.type === "verse");
  }, [bibles, effectiveKeyB, localVersionB, navState.bookId, navState.chapterId]);

  const hasLocalNav = presentation.type === "bible" && navState.verseIndex !== -1 && chapterVersesA.length > 0;

  // Previous, Current, and Next verse objects
  const prevVerseA = hasLocalNav && navState.verseIndex > 0 ? chapterVersesA[navState.verseIndex - 1] : null;
  const currVerseA = hasLocalNav ? chapterVersesA[navState.verseIndex] : null;
  const nextVerseA = hasLocalNav && navState.verseIndex < chapterVersesA.length - 1 ? chapterVersesA[navState.verseIndex + 1] : null;

  const findMatchingB = (verseObj) => {
    if (!verseObj || localVersionB === "NONE") return null;
    return chapterVersesB.find((v) => v.id === verseObj.id) || null;
  };

  const prevVerseB = findMatchingB(prevVerseA);
  const currVerseB = findMatchingB(currVerseA);
  const nextVerseB = findMatchingB(nextVerseA);

  // Final display strings for the Center (Current) Verse
  const useFirebaseDirectly = !hasLocalNav || (!navState.isLocalOverride && localVersionA === "LIVE");
  const displayBody1 = useFirebaseDirectly ? presentation.body1 : (currVerseA?.text || presentation.body1);

  const displayBody2 = localVersionB === "NONE"
    ? ""
    : (!hasLocalNav || (!navState.isLocalOverride && localVersionB === "LIVE"))
      ? presentation.body2
      : (currVerseB?.text || "");

  // Dynamic Title for Center Verse
  const displayTitle = useMemo(() => {
    if (!hasLocalNav || (!navState.isLocalOverride && localVersionA === "LIVE" && localVersionB === "LIVE")) {
      return presentation.title;
    }
    const nameA = bibles[effectiveKeyA]?.data?.[navState.bookId]?.name;
    const nameB = localVersionB !== "NONE" && effectiveKeyB
      ? bibles[effectiveKeyB]?.data?.[navState.bookId]?.name
      : null;
    const bookLabel = nameA && nameB && nameA !== nameB ? `${nameA} (${nameB})` : (nameA || "");
    return `${bookLabel} ${navState.chapterId}:${currVerseA?.id || ""}`;
  }, [hasLocalNav, navState, localVersionA, localVersionB, effectiveKeyA, effectiveKeyB, bibles, currVerseA, presentation.title]);

  // FitText refs for the center verse
  const primaryRef = useFitText(displayBody1, 100);
  const secondaryRef = useFitText(displayBody2, 85);

  // Local Prev / Next handlers
  const handlePrevVerse = () => {
    if (!hasLocalNav || navState.verseIndex <= 0) return;
    setNavState((prev) => ({
      ...prev,
      verseIndex: prev.verseIndex - 1,
      isLocalOverride: true
    }));
  };

  const handleNextVerse = () => {
    if (!hasLocalNav || navState.verseIndex >= chapterVersesA.length - 1) return;
    setNavState((prev) => ({
      ...prev,
      verseIndex: prev.verseIndex + 1,
      isLocalOverride: true
    }));
  };

  const handleBackToLive = () => {
    const resolved = resolveReferenceFromTitle(presentation.title, bibles);
    if (resolved) {
      setNavState({ ...resolved, isLocalOverride: false });
    }
  };

  const formatVerseText = (text) => {
    if (!text) return "";

    const parts = text.split(/(\*\*\*.*?\*\*\*)/g);

    return parts.map((part, index) => {
      if (part.startsWith("***") && part.endsWith("***")) {
        const innerText = part.slice(3, -3);
        return (
          <span key={index} className="highlight-yellow">
            {innerText}
          </span>
        );
      }

      let cleanText = part.replace(/\s+/g, ' ').trim();
      if (!cleanText) return null;

      return <span key={index}>{cleanText}</span>;
    });
  };

  return (
    <div>
      <Splash />
      {/* Small Floating Notes Icon Button */}
      <button
        className="stage-notes-fab"
        onClick={() => setIsNotesOpen(true)}
        title="Prayer Requests & Testimonies"
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
          <line x1="10" y1="9" x2="8" y2="9" />
        </svg>
        {notes.length > 0 && <span className="notes-badge">{notes.length}</span>}
      </button>

      {/* Prayer Requests & Testimonies Card Modal */}
      {/* Prayer Requests & Testimonies Modal */}
      {isNotesOpen && (
        <div className="notes-modal-overlay" onClick={closeNotesModal}>
          <div className="notes-modal" onClick={(e) => e.stopPropagation()}>
            <div className="notes-modal-header">
              {selectedNote ? (
                <button
                  className="notes-back-btn"
                  onClick={() => setSelectedNote(null)}
                >
                  ← Back
                </button>
              ) : (
                <h3>Prayer Requests &amp; Testimonies (Last 7 Days)</h3>
              )}
              <button className="notes-close-btn" onClick={closeNotesModal}>✕</button>
            </div>

            {selectedNote ? (
              /* FULL VIEW (When a card is clicked) */
              <div className="note-detail-view">
                <div className="note-detail-meta">
                  <span
                    className={`note-tag ${
                      selectedNote.type?.toLowerCase().includes('prayer')
                        ? 'tag-prayer'
                        : 'tag-testimony'
                    }`}
                  >
                    {selectedNote.type?.toLowerCase().includes('prayer')
                      ? 'Prayer Request'
                      : 'Testimony'}
                  </span>
                  <span className="note-date">
                    {new Date(selectedNote.timestamp).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric'
                    })}
                  </span>
                </div>
                <h2 className="note-detail-author">{selectedNote.name}</h2>
                <p className="note-detail-full">{selectedNote.details}</p>
              </div>
            ) : (
              /* COMPACT CARDS GRID (Name + Summary only) */
              <div className="notes-cards-grid">
                {notes.length === 0 ? (
                  <p className="notes-empty">No recent prayer requests or testimonies.</p>
                ) : (
                  notes.map((item) => {
                    const isPrayer = item.type?.toLowerCase().includes('prayer');
                    return (
                      <div
                        key={item.id}
                        className={`note-card ${isPrayer ? 'note-prayer' : 'note-testimony'}`}
                        onClick={() => setSelectedNote(item)}
                        role="button"
                        tabIndex={0}
                      >
                        <div className="note-card-header">
                          <span className={`note-tag ${isPrayer ? 'tag-prayer' : 'tag-testimony'}`}>
                            {isPrayer ? 'Prayer Request' : 'Testimony'}
                          </span>
                          {/* Optional: uncomment if you also want the date back
                          <span className="note-date">
                            {new Date(item.timestamp).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short'
                            })}
                          </span>
                          */}
                        </div>
                        <h4 className="note-author">{item.name}</h4>
                        <p className="note-body">
                          {item.summary || item.details}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      )}
      <div className={`presentation-wrapper ${presentation.type} ${themeClass} ${isBlank ? 'Blank' : ''}`}>
        <h2 className="verse-title">{displayTitle}</h2>

        <div className="stage-verses-stack">
          {/* PREVIOUS VERSE (Dimmed & Smaller) */}
          {hasLocalNav && (
            <div
              className={`adjacent-verse prev-verse ${prevVerseA ? 'clickable' : 'empty'}`}
              onClick={handlePrevVerse}
            >
              {prevVerseA && (
                <>
                  <div className="adjacent-primary">
                    <span className="adj-num">{prevVerseA.id}</span>
                    {formatVerseText(prevVerseA.text)}
                  </div>
                  {prevVerseB && (
                    <div className="adjacent-secondary">
                      {formatVerseText(prevVerseB.text)}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* CURRENT VERSE (Center, 100% Opacity) */}
          <div className="content-wrapper current-verse-center">
            <div className="verse-body">
              <div ref={primaryRef} className="text-fit-box primary-language">
                <div className="inner-text">
                  {isBlank || displayBody1 === "Blank" ? "" : formatVerseText(displayBody1)}
                </div>
              </div>
            </div>
            {displayBody2 && (
              <div className="verse-body">
                <div ref={secondaryRef} className="text-fit-box secondary-language">
                  <div className="inner-text">
                    {formatVerseText(displayBody2)}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* NEXT VERSE (Dimmed & Smaller) */}
          {hasLocalNav && (
            <div
              className={`adjacent-verse next-verse ${nextVerseA ? 'clickable' : 'empty'}`}
              onClick={handleNextVerse}
            >
              {nextVerseA && (
                <>
                  <div className="adjacent-primary">
                    <span className="adj-num">{nextVerseA.id}</span>
                    {formatVerseText(nextVerseA.text)}
                  </div>
                  {nextVerseB && (
                    <div className="adjacent-secondary">
                      {formatVerseText(nextVerseB.text)}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* LOCAL VIEWER CONTROLS (Does not affect Firebase) */}
        {!isBlank && presentation.type === "bible" && Object.keys(bibles).length > 0 && (
          <div className="stage-local-controls">
            <button
              className="stage-ctrl-btn"
              onClick={handlePrevVerse}
              disabled={!prevVerseA}
              title="Previous Verse (Local)"
            >
              ◀ Prev
            </button>

            <select
              className="stage-ctrl-select"
              value={localVersionA}
              onChange={(e) => setLocalVersionA(e.target.value)}
            >
              <option value="LIVE">Primary: Live</option>
              {Object.values(bibles).map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>

            <select
              className="stage-ctrl-select"
              value={localVersionB}
              onChange={(e) => setLocalVersionB(e.target.value)}
            >
              <option value="LIVE">Secondary: Live</option>
              <option value="NONE">Secondary: None</option>
              {Object.values(bibles).map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>

            {navState.isLocalOverride && (
              <button
                className="stage-ctrl-btn live-sync-btn"
                onClick={handleBackToLive}
                title="Return to Presenter's Live Verse"
              >
                ● Live
              </button>
            )}

            <button
              className="stage-ctrl-btn"
              onClick={handleNextVerse}
              disabled={!nextVerseA}
              title="Next Verse (Local)"
            >
              Next ▶
            </button>
          </div>
        )}

        {!isBlank && <Footer />}
      </div>
    </div>
  );
};

export default StageView;