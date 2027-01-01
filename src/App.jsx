import React, { useState, useRef, useEffect } from 'react';
import { supabase, supabaseLegacy } from './supabaseClient.js';

const db = {};

const pcsCriteria = {
  composition: ["Multidimensional use of space and design of movements", "Connections between and within elements", "Choreography reflecting musical phrase and form", "Pattern and ice coverage", "Unity"],
  presentation: ["Expressiveness & projection", "Variety and contrast of energy and of movements", "Musical sensitivity and timing", "Oneness and awareness of space"],
  skatingSkills: ["Variety of edges, steps, turns, movements and directions", "Clarity of edges, steps, turns, movements and body control", "Balance and glide", "Flow", "Power and speed", "Unison"]
};

const createInitialElements = () => Array.from({ length: 16 }, (_, i) => ({
  id: i + 1, name: '', goe: null, fall: false, info: ''
}));

const createInitialPcs = () => ({
  composition: '',
  presentation: '',
  skatingSkills: ''
});

const createInitialPcsSubScores = () => ({
  composition: Array(pcsCriteria.composition.length).fill(null),
  presentation: Array(pcsCriteria.presentation.length).fill(null),
  skatingSkills: Array(pcsCriteria.skatingSkills.length).fill(null),
});

const normalizePlannedElement = (elementName) => String(elementName || '')
  .split('+')
  .map(part => {
    const suffixMatch = part.match(/^(.*(?:Sp|Sq|Tw|Li|Ds))(?:.*)$/i);
    if (suffixMatch) return suffixMatch[1];
    const baseSuffixMatch = part.match(/^(.*(?:A|Lz|F|Lo|S|T))(?:qb|b)$/i);
    return baseSuffixMatch ? baseSuffixMatch[1] : part;
  })
  .join('+');

const normalizeElements = (savedElements) => {
  if (!Array.isArray(savedElements)) return createInitialElements();

  return Array.from({ length: 16 }, (_, index) => {
    const element = savedElements[index] || {};
    return {
      id: index + 1,
      name: typeof element.name === 'string' ? element.name : '',
      goe: typeof element.goe === 'number' ? element.goe : null,
      fall: element.fall === true,
      info: typeof element.info === 'string' ? element.info : ''
    };
  });
};

const normalizePcs = (savedPcs) => ({
  composition: typeof savedPcs?.composition === 'string' && savedPcs.composition !== '0.00'
    ? savedPcs.composition
    : '',
  presentation: typeof savedPcs?.presentation === 'string' && savedPcs.presentation !== '0.00'
    ? savedPcs.presentation
    : '',
  skatingSkills: typeof savedPcs?.skatingSkills === 'string' && savedPcs.skatingSkills !== '0.00'
    ? savedPcs.skatingSkills
    : ''
});

const normalizePcsSubScores = (savedScores) => Object.fromEntries(
  Object.keys(pcsCriteria).map(category => [
    category,
    Array.from(
      { length: pcsCriteria[category].length },
      (_, index) => savedScores?.[category]?.[index] ?? null
    )
  ])
);

const buildEmbedUrl = (videoUrl) => {
  if (!videoUrl) return '';
  let finalUrl = videoUrl;
  try {
    const ytRegex = /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i;
    const ytMatch = videoUrl.match(ytRegex);
    if (ytMatch?.[1]) {
      finalUrl = `https://www.youtube-nocookie.com/embed/${ytMatch[1]}?playsinline=1&autoplay=0&rel=0`;
    } else if (videoUrl.match(/(BV[a-zA-Z0-9]+)/)) {
      finalUrl = `https://player.bilibili.com/player.html?bvid=${videoUrl.match(/(BV[a-zA-Z0-9]+)/)[1]}&autoplay=0`;
    } else if (videoUrl.match(/vimeo\.com\/(?:video\/)?([0-9]+)/)) {
      finalUrl = `https://player.vimeo.com/video/${videoUrl.match(/vimeo\.com\/(?:video\/)?([0-9]+)/)[1]}?autoplay=0`;
    } else {
      const iframeMatch = videoUrl.match(/src="([^"]+)"/);
      if (iframeMatch?.[1]) finalUrl = iframeMatch[1];
    }
  } catch (error) {
    console.warn("URL Error", error);
  }
  return finalUrl;
};

export default function App() {
  const [elements, setElements] = useState(createInitialElements);
  const [blindElementRows, setBlindElementRows] = useState([]);
  const [blindPcsFields, setBlindPcsFields] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isSent, setIsSent] = useState(false);
  const [notification, setNotification] = useState(''); 
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  
  const [isJudgeMode, setIsJudgeMode] = useState(false);

  const [isEventModalOpen, setIsEventModalOpen] = useState(false);
  const [availableEvents, setAvailableEvents] = useState([]);
  const [eventSearchQuery, setEventSearchQuery] = useState('');

  const [pcs, setPcs] = useState(createInitialPcs);
  const [pcsSubScores, setPcsSubScores] = useState(createInitialPcsSubScores);

  // ★ PCS 新版面板狀態
  const [isPcsPanelOpen, setIsPcsPanelOpen] = useState(false);
  const [activePcsCategory, setActivePcsCategory] = useState('composition');
  const [activeModalField, setActiveModalField] = useState('overall');
  
  const [isInputMode, setIsInputMode] = useState(false);
  
  const [videoUrl, setVideoUrl] = useState('');
  const [embedUrl, setEmbedUrl] = useState('');

  const [showBlocker, setShowBlocker] = useState(false);
  const [blockerState, setBlockerState] = useState({ x: 100, y: 100, width: 250, height: 100 });
  const dragInfo = useRef({ isDragging: false, isResizing: false, startX: 0, startY: 0, initialX: 0, initialY: 0, initialW: 0, initialH: 0 });

  const [skaterList, setSkaterList] = useState([]);
  const [currentSkaterIndex, setCurrentSkaterIndex] = useState(0);
  const [skaterInfo, setSkaterInfo] = useState({ id: '', comp: '', stn: '1', noc: '', name: 'WAITING FOR DATA...' });

  useEffect(() => {
    if (notification) {
      const timer = setTimeout(() => setNotification(''), 3000);
      return () => clearTimeout(timer);
    }
  }, [notification]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setIsUnlocked(Boolean(session));
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsUnlocked(Boolean(session));
    });

    return () => authListener.subscription.unsubscribe();
  }, []);

  const handleUnlockApp = async () => {
    setIsLoggingIn(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPassword
      });
      if (error) throw error;
    } catch (error) {
      setNotification(`❌ 登入失敗：${error.message}`);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleVideoLoad = () => {
    if (!videoUrl) return;
    setEmbedUrl(buildEmbedUrl(videoUrl));
  };

  const startDrag = (e) => { e.stopPropagation(); try { e.target.setPointerCapture(e.pointerId); } catch {} dragInfo.current = { ...dragInfo.current, isDragging: true, isResizing: false, startX: e.clientX, startY: e.clientY, initialX: blockerState.x, initialY: blockerState.y }; };
  const onDragMove = (e) => { if (!dragInfo.current.isDragging) return; setBlockerState(prev => ({ ...prev, x: dragInfo.current.initialX + (e.clientX - dragInfo.current.startX), y: dragInfo.current.initialY + (e.clientY - dragInfo.current.startY) })); };
  const stopDrag = (e) => { dragInfo.current.isDragging = false; try { e.target.releasePointerCapture(e.pointerId); } catch {} };
  const startResize = (e) => { e.stopPropagation(); try { e.target.setPointerCapture(e.pointerId); } catch {} dragInfo.current = { ...dragInfo.current, isDragging: false, isResizing: true, startX: e.clientX, startY: e.clientY, initialW: blockerState.width, initialH: blockerState.height }; };
  const onResizeMove = (e) => { if (!dragInfo.current.isResizing) return; setBlockerState(prev => ({ ...prev, width: Math.max(150, dragInfo.current.initialW + (e.clientX - dragInfo.current.startX)), height: Math.max(60, dragInfo.current.initialH + (e.clientY - dragInfo.current.startY)) })); };
  const stopResize = (e) => { dragInfo.current.isResizing = false; try { e.target.releasePointerCapture(e.pointerId); } catch {} };

  const submitScoresToBackend = async () => {
    setIsSent(true); 
    const isNewSkater = !skaterInfo.id;
    const parsedStn = parseInt(skaterInfo.stn, 10);

    if (!skaterInfo.comp.trim()) {
      alert('請輸入 Event Name。');
      setIsSent(false);
      return;
    }
    if (!Number.isInteger(parsedStn) || parsedStn <= 0) {
      alert('請輸入有效的 STN，供後續 Protocol PDF 對齊。');
      setIsSent(false);
      return;
    }
    const skaterName = skaterInfo.name.trim();
    const hasSkaterName = Boolean(skaterName) && skaterName !== 'WAITING FOR DATA...';

    const original_elements = elements.map(el => ({ name: el.name, info: el.info }));
    const submissionElements = elements.map((element, index) => ({
      ...element,
      goe: blindElementRows.includes(index) ? null : element.goe
    }));
    const submissionPcs = Object.fromEntries(
      Object.keys(pcs).map(category => [
        category,
        blindPcsFields.includes(`${category}:overall`) || !pcs[category] ? '0.00' : pcs[category]
      ])
    );
    const submissionPcsSubScores = Object.fromEntries(
      Object.keys(pcsSubScores).map(category => [
        category,
        pcsSubScores[category].map((score, index) =>
          blindPcsFields.includes(`${category}:${index}`) ? null : score
        )
      ])
    );
    const payload = {
      stn: parsedStn,
      noc: skaterInfo.noc,
      competition: skaterInfo.comp,
      ...(skaterInfo.factor ? { factor: Number(skaterInfo.factor) } : {}),
      elements: submissionElements,
      original_elements: original_elements,
      pcs: submissionPcs,
      pcs_criteria: submissionPcsSubScores,
      timestamp: new Date().toISOString()
    };
    if (hasSkaterName) payload.skater = skaterName;


    try {
      const saved = isNewSkater
        ? await supabaseLegacy.addDoc(
            supabaseLegacy.collection(db, "scores"),
            payload
          )
        : await supabaseLegacy.setDoc(
            supabaseLegacy.doc(db, "scores", skaterInfo.id),
            payload
          );
      const savedSkaterInfo = isNewSkater
        ? { ...skaterInfo, id: saved.id }
        : skaterInfo;
      setSkaterInfo(savedSkaterInfo);
      setSkaterList(previousList => previousList.map((skater, index) => (
        index === currentSkaterIndex
          ? { ...skater, ...savedSkaterInfo, elements: submissionElements, pcs: submissionPcs, pcsSubScores: submissionPcsSubScores, isSent: true }
          : skater
      )));
      setNotification(`✅ 已成功將 [${skaterInfo.name}] 的成績發送至 Supabase 雲端！`);
    } catch (error) {
      alert(`傳送失敗！\n錯誤訊息: ${error.message}`);
      setIsSent(false); 
    }
  };

  const resetScoresAndElements = (fullReset = false) => {
    if (fullReset) setElements(createInitialElements());
    setActiveIndex(0); 
    setPcs(createInitialPcs());
    setPcsSubScores(createInitialPcsSubScores());
    setIsSent(false);
  };

  const handleNewProgram = (requireConfirm = true) => {
    if (!requireConfirm || window.confirm("確定要清空所有資料嗎？")) {
      resetScoresAndElements(true);
      setBlindElementRows([]);
      setBlindPcsFields([]);
      setIsJudgeMode(false);
      setSkaterInfo({ id: '', comp: skaterInfo.comp, stn: '1', noc: '', name: '' });
      setSkaterList([]);
      setCurrentSkaterIndex(0);
      setVideoUrl('');
      setEmbedUrl('');
      setIsPcsPanelOpen(false); // 關閉 PCS 面板
    }
  };

  const promptForEventSelection = async () => {
    setEventSearchQuery(''); 
    setNotification("⏳ 正在讀取雲端賽事清單...");
    try {
        const snap = await supabaseLegacy.getDocs(supabaseLegacy.collection(db, "scores"));
        const compSet = new Set();
        snap.forEach(doc => {
            if (doc.data().competition) compSet.add(doc.data().competition);
        });
        setAvailableEvents(Array.from(compSet).sort());
        setIsEventModalOpen(true);
        setNotification("");
    } catch (e) {
        setNotification(`❌ 讀取清單失敗: ${e.message}`);
    }
  };

  const handleImportFromSupabase = async (selectedComp = null) => {
    const compName = typeof selectedComp === 'string' ? selectedComp : '';
    
    if (!compName) {
        promptForEventSelection();
        return;
    }
    
    setIsEventModalOpen(false);
    setNotification(`⏳ 正在從雲端載入賽事：[${compName}]...`);
    
    try {
        const q = supabaseLegacy.query(
          supabaseLegacy.collection(db, "scores"),
          supabaseLegacy.where("competition", "==", compName)
        );
        const snap = await supabaseLegacy.getDocs(q);
        let loadedSkaters = [];

        snap.forEach(doc => {
            const data = doc.data();
            const pNames = (Array.isArray(data.planned_elements) ? data.planned_elements : (data.planned_elements ? String(data.planned_elements).split(',').map(s=>s.trim()) : []))
              .map(normalizePlannedElement);
            const pInfos = Array.isArray(data.planned_info) ? data.planned_info : (data.planned_info ? String(data.planned_info).split(',').map(s=>s.trim()) : []);
            const pFalls = Array.isArray(data.planned_falls) ? data.planned_falls.map(v => v === true || String(v) === 'true') : (data.planned_falls ? String(data.planned_falls).split(',').map(s=>s.trim()==='true') : []);
            
            const officialElements = Array.from({ length: 16 }, (_, i) => ({
                name: pNames[i] || '',
                info: pInfos[i] || '',
                fall: pFalls[i] || false
            }));

            const initialUIElements = Array.from({ length: 16 }, (_, i) => ({
                id: i + 1, name: '', goe: null, fall: false, info: ''
            }));

            loadedSkaters.push({
                id: doc.id,
                comp: data.competition || compName,
                stn: data.stn || '',
                noc: data.noc || '',
                name: data.skater || '',
                factor: data.factor || '',
                officialElements: officialElements,
                elements: normalizeElements(data.elements || initialUIElements),
                pcs: normalizePcs(data.pcs),
                pcsSubScores: normalizePcsSubScores(data.pcs_criteria),
                isSent: Boolean(data.timestamp && Array.isArray(data.elements))
            });
        });

        if (loadedSkaters.length === 0) {
            setNotification(`❌ 找不到賽事 [${compName}] 的名單`);
            return;
        }

        loadedSkaters.sort((a, b) => (parseInt(a.stn) || 0) - (parseInt(b.stn) || 0));

        setSkaterList(loadedSkaters);
        setCurrentSkaterIndex(0);
        setSkaterInfo(loadedSkaters[0]);
        const eventVideoUrl = await supabaseLegacy.getEventVideo(compName);
        setVideoUrl(eventVideoUrl || '');
        setEmbedUrl(buildEmbedUrl(eventVideoUrl || ''));
        
        setIsJudgeMode(false); 
        resetScoresAndElements(false);
        setElements(loadedSkaters[0].elements);
        setBlindElementRows(Array.from({ length: 16 }, (_, index) => index));
        setBlindPcsFields([
          ...['composition', 'presentation', 'skatingSkills'].flatMap(category => [
            `${category}:overall`,
            ...Array.from({ length: pcsCriteria[category].length }, (_, index) => `${category}:${index}`)
          ])
        ]);
        setPcs(loadedSkaters[0].pcs);
        setPcsSubScores(loadedSkaters[0].pcsSubScores);
        setIsSent(loadedSkaters[0].isSent);
        setIsPcsPanelOpen(false); // 關閉面板
        
        setNotification(`✅ 成功載入 ${loadedSkaters.length} 位選手資料 (盲測模式)！`);
        
    } catch (error) {
        console.error("載入失敗:", error);
        setNotification(`❌ 載入失敗: ${error.message}`);
    }
  };

  const toggleJudgeMode = () => {
    const newMode = !isJudgeMode;
    setIsJudgeMode(newMode);
    
    if (newMode && skaterList.length > 0) {
        setBlindElementRows([]);
        const official = skaterList[currentSkaterIndex].officialElements;
        if (official) {
            const updatedElements = elements.map((el, i) => ({
                ...el,
                name: official[i].name,   
                info: official[i].info,   
                fall: official[i].fall    
            }));
            setElements(updatedElements);
            setSkaterList(previousList => previousList.map((skater, index) => (
              index === currentSkaterIndex
                ? { ...skater, elements: updatedElements }
                : skater
            )));
            setIsSent(false);
        }
    }
  };

  const handleNextSkater = () => {
    if (skaterList.length === 0) {
      if (isSent) {
        const currentStn = parseInt(skaterInfo.stn, 10);
        const nextStn = Number.isInteger(currentStn) && currentStn > 0
          ? currentStn + 1
          : 1;
        resetScoresAndElements(true);
        setBlindElementRows([]);
        setBlindPcsFields([]);
        setIsJudgeMode(false);
        setSkaterInfo({
          id: '',
          comp: skaterInfo.comp,
          stn: String(nextStn),
          noc: '',
          name: ''
        });
        setIsPcsPanelOpen(false);
        setNotification('➡️ 已建立下一位空白表單，可繼續輸入。');
      }
      return;
    }

    setSkaterList(previousList => previousList.map((skater, index) => (
      index === currentSkaterIndex
        ? { ...skater, ...skaterInfo, elements, pcs, pcsSubScores, isSent }
        : skater
    )));

    if (currentSkaterIndex < skaterList.length - 1) {
      const nextIdx = currentSkaterIndex + 1;
      setCurrentSkaterIndex(nextIdx);
      setSkaterInfo(skaterList[nextIdx]);
      
      setIsJudgeMode(false); 
      resetScoresAndElements(false);
      setElements(skaterList[nextIdx].elements);
      setBlindElementRows(Array.from({ length: 16 }, (_, index) => index));
      setBlindPcsFields([
        ...['composition', 'presentation', 'skatingSkills'].flatMap(category => [
          `${category}:overall`,
          ...Array.from({ length: pcsCriteria[category].length }, (_, index) => `${category}:${index}`)
        ])
      ]);
      setPcs(skaterList[nextIdx].pcs);
      setPcsSubScores(skaterList[nextIdx].pcsSubScores);
      setIsSent(skaterList[nextIdx].isSent);
      setIsPcsPanelOpen(false); // 切換選手時關閉面板
    } else {
      if (window.confirm("已經是最後一位選手了！要開啟空白表單嗎？")) {
        const lastImportedStn = parseInt(skaterList[skaterList.length - 1]?.stn, 10);
        const nextStn = Number.isInteger(lastImportedStn) && lastImportedStn > 0
          ? lastImportedStn + 1
          : 1;
        setSkaterList([]);
        resetScoresAndElements(true);
        setBlindElementRows([]);
        setBlindPcsFields([]);
        setIsJudgeMode(false);
        setSkaterInfo({
          id: '',
          comp: skaterInfo.comp,
          stn: String(nextStn),
          noc: '',
          name: ''
        });
        setIsPcsPanelOpen(false);
      }
    }
  };

  const handleGoeClick = (score) => {
    setBlindElementRows(previous => previous.filter(index => index !== activeIndex));
    const newElements = elements.map((element, index) => (
      index === activeIndex ? { ...element, goe: score } : element
    ));
    setElements(newElements);
    setIsSent(false);
    if (activeIndex < 15) setActiveIndex(activeIndex + 1);
  };

  const appendToName = (str) => {
    setBlindElementRows(previous => previous.filter(index => index !== activeIndex));
    const newElements = elements.map((element, index) => {
      if (index !== activeIndex) return element;

      let current = element.name || '';
      const isJumpStr = /^([1-5]|Th)(T|S|Lo|F|Lz|A)$/.test(str) || /^[1-5](T|S|Lo|F|Lz|A)$/.test(str);
      if (isJumpStr && current.length > 0) {
        if (!current.endsWith('+') && !current.endsWith('+Eu+') && !current.endsWith('+SEQ') && !current.endsWith('+REP') && !current.endsWith('+COMBO') && !current.endsWith('*')) {
          current += '+';
        }
      }
      return { ...element, name: current + str };
    });
    setElements(newElements);
    setIsSent(false);
  };

  const clearName = () => {
    setBlindElementRows(previous => previous.filter(index => index !== activeIndex));
    const newElements = elements.map((element, index) => (
      index === activeIndex ? { ...element, name: '' } : element
    ));
    setElements(newElements);
    setIsSent(false);
  };

  const toggleFall = (index, e) => {
    e.stopPropagation();
    setBlindElementRows(previous => previous.filter(rowIndex => rowIndex !== index));
    const newElements = elements.map((element, elementIndex) => (
      elementIndex === index ? { ...element, fall: !element.fall } : element
    ));
    setElements(newElements);
    setActiveIndex(index);
    setIsSent(false);
  };

  // ★ PCS 新版邏輯：直接寫入 State
  const openPcsModal = (category) => {
    setActivePcsCategory(category); 
    setActiveModalField('overall'); 
    setIsPcsPanelOpen(true);
  };

  const handleModalNumberClick = (num) => {
    const val = `${num}.00`;
    const fieldKey = activeModalField === 'overall'
      ? `${activePcsCategory}:overall`
      : `${activePcsCategory}:${activeModalField}`;
    setBlindPcsFields(previous => previous.filter(field => field !== fieldKey));
    if (activeModalField === 'overall') {
        setPcs(prev => ({ ...prev, [activePcsCategory]: val }));
    } else {
        setPcsSubScores(prev => {
            const newScores = [...prev[activePcsCategory]];
            newScores[activeModalField] = val;
            return { ...prev, [activePcsCategory]: newScores };
        });
    }
    setIsSent(false);
  };

  const handleModalDecimalClick = (dec) => {
    const fieldKey = activeModalField === 'overall'
      ? `${activePcsCategory}:overall`
      : `${activePcsCategory}:${activeModalField}`;
    setBlindPcsFields(previous => previous.filter(field => field !== fieldKey));
    if (activeModalField === 'overall') {
        setPcs(prev => {
            const current = prev[activePcsCategory] || '0.00';
            return { ...prev, [activePcsCategory]: `${current.split('.')[0] || '0'}${dec}` };
        });
    } else {
        setPcsSubScores(prev => {
            const newScores = [...prev[activePcsCategory]];
            const current = newScores[activeModalField] || '0.00';
            newScores[activeModalField] = `${current.split('.')[0] || '0'}${dec}`;
            return { ...prev, [activePcsCategory]: newScores };
        });
    }
    setIsSent(false);
  };

  const updateSkaterInfo = (field, value) => {
    setSkaterInfo(previous => ({ ...previous, [field]: value }));
    setIsSent(false);
  };

  const filteredEvents = availableEvents.filter(ev => ev.toLowerCase().includes(eventSearchQuery.toLowerCase()));

  // 計算平均分
  const currentSubScores = pcsSubScores[activePcsCategory] || [];
  const filledScores = currentSubScores
    .filter((score, index) => !blindPcsFields.includes(`${activePcsCategory}:${index}`) && score !== null)
    .map(Number);
  const calculatedAvg = filledScores.length > 0 ? (filledScores.reduce((a, b) => a + b, 0) / filledScores.length).toFixed(2) : '--';
  
  const goeButtons = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];

  if (!isUnlocked) {
    return (
      <div className="h-screen w-screen bg-[#070b12] text-slate-100 flex items-center justify-center px-4">
        <div className="w-full max-w-md bg-[#121925] border border-slate-700 rounded-3xl p-8 shadow-2xl">
          <h1 className="text-3xl font-black text-sky-400 mb-4 text-center">Scoring App 登入</h1>
          <p className="text-slate-400 mb-6">請使用 Supabase Email 與密碼登入。</p>
          <form onSubmit={(event) => { event.preventDefault(); handleUnlockApp(); }} className="space-y-4">
            <input
              type="email"
              autoComplete="username"
              required
              value={loginEmail}
              onChange={(event) => setLoginEmail(event.target.value)}
              className="w-full bg-[#0d1420] border border-slate-700 rounded-xl px-4 py-3 text-white outline-none focus:border-sky-500"
              placeholder="Email"
            />
            <input
              type="password"
              autoComplete="current-password"
              required
              value={loginPassword}
              onChange={(event) => setLoginPassword(event.target.value)}
              className="w-full bg-[#0d1420] border border-slate-700 rounded-xl px-4 py-3 text-white outline-none focus:border-sky-500"
              placeholder="密碼"
            />
            <button
              type="submit"
              disabled={isLoggingIn}
              className="w-full bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold py-3 rounded-xl transition-colors"
            >
              {isLoggingIn ? '登入中…' : '登入'}
            </button>
          </form>
          {notification && <p role="alert" className="text-rose-400 text-sm mt-4">{notification}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[#1a1a1a] text-slate-100 font-sans select-none overflow-hidden relative">
      
      {/* 賽事選擇 Modal */}
      {isEventModalOpen && (
        <div className="absolute inset-0 bg-black/80 z-[100] flex items-center justify-center backdrop-blur-sm">
          <div className="bg-[#1a1a1a] border border-slate-600 rounded-lg shadow-2xl w-[500px] max-h-[80vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-[#0b5394] font-black text-xl tracking-widest text-white border-b border-black flex justify-between items-center shrink-0">
              <span>SELECT COMPETITION</span>
              <button onClick={() => setIsEventModalOpen(false)} className="text-white hover:text-red-400 font-bold">✕</button>
            </div>
            
            <div className="p-4 bg-[#222] border-b border-slate-700 shrink-0">
                <div className="relative">
                    <span className="absolute inset-y-0 left-3 flex items-center text-slate-400">🔍</span>
                    <input type="text" placeholder="Search events..." value={eventSearchQuery} onChange={(e) => setEventSearchQuery(e.target.value)} className="w-full bg-[#111] border border-slate-600 text-white rounded-lg pl-10 pr-4 py-3 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all font-bold"/>
                </div>
            </div>

            <div className="p-4 flex flex-col gap-3 overflow-y-auto">
              {filteredEvents.length === 0 ? (
                <div className="text-slate-400 text-center py-4 font-bold">No matching events found.</div>
              ) : (
                filteredEvents.map(ev => (
                  <button key={ev} onClick={() => handleImportFromSupabase(ev)} className="w-full text-left px-5 py-4 bg-[#2a2a2a] hover:bg-[#3a3a3a] text-slate-200 font-bold rounded border border-slate-700 transition-colors text-lg flex items-center justify-between group">
                    <span>{ev}</span><span className="text-slate-500 group-hover:text-blue-400 transition-colors text-sm">➔</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Blocker */}
      {showBlocker && (
        <div style={{ position: 'absolute', top: blockerState.y, left: blockerState.x, width: blockerState.width + 'px', height: blockerState.height + 'px', zIndex: 9999 }} className="bg-black border-2 border-slate-500 shadow-[0_10px_40px_rgba(0,0,0,0.8)] flex flex-col rounded-md overflow-visible relative">
          <div className="bg-slate-800 h-8 w-full cursor-move flex justify-between items-center px-3 shrink-0 select-none border-b border-slate-600 rounded-t-sm touch-none" onPointerDown={startDrag} onPointerMove={onDragMove} onPointerUp={stopDrag} onPointerCancel={stopDrag}>
            <span className="text-[11px] font-bold text-slate-400 tracking-wider">SCORE BLOCKER</span>
            <button onClick={(e) => {e.stopPropagation(); setShowBlocker(false);}} className="text-slate-400 hover:text-red-500 font-bold text-sm bg-slate-700/50 hover:bg-slate-700 w-6 h-6 flex items-center justify-center rounded">✕</button>
          </div>
          <div className="flex-1 bg-black w-full h-full"></div>
          <div className="absolute bottom-0 right-0 w-8 h-8 cursor-se-resize flex items-end justify-end p-1 touch-none" onPointerDown={startResize} onPointerMove={onResizeMove} onPointerUp={stopResize} onPointerCancel={stopResize}>
             <div className="w-4 h-4 opacity-50 relative pointer-events-none">
                 <div className="absolute right-0 bottom-0 w-full h-[2px] bg-white transform -rotate-45 translate-x-1 translate-y-[-2px]"></div>
                 <div className="absolute right-0 bottom-0 w-3/4 h-[2px] bg-white transform -rotate-45 translate-x-[2px] translate-y-[-6px]"></div>
                 <div className="absolute right-0 bottom-0 w-1/2 h-[2px] bg-white transform -rotate-45 translate-x-[3px] translate-y-[-10px]"></div>
             </div>
          </div>
        </div>
      )}

      {notification && <div className="absolute top-16 left-1/2 transform -translate-x-1/2 bg-green-600 text-white px-6 py-3 rounded shadow-2xl z-[100] font-bold text-lg border-2 border-green-400 animate-bounce">{notification}</div>}

      {/* TOP HEADER */}
      <div className="h-16 bg-[#2b3036] border-b border-black flex items-center px-2 text-sm font-bold shrink-0">
        <div className="text-green-500 px-3 tracking-widest text-lg">MAIN</div>
        <button onClick={toggleJudgeMode} className={`px-4 py-1.5 rounded-sm shadow-inner ml-2 text-lg font-black transition-all ${isJudgeMode ? 'bg-orange-500 text-white shadow-[0_0_15px_rgba(249,115,22,0.6)] border border-orange-300' : 'bg-slate-700 text-slate-400 hover:bg-slate-600'}`}>JUDGE</button>
        <div className="ml-4 flex flex-col justify-center leading-tight border-l border-slate-600 pl-4">
          <input type="text" value={skaterInfo.comp} onChange={e => updateSkaterInfo('comp', e.target.value)} className="bg-transparent text-white text-base outline-none hover:bg-slate-700 px-1 rounded w-[300px]" placeholder="Competition Name" />
          <div className="flex items-center text-yellow-400 text-sm mt-0.5 tracking-wide">
            <span className="mr-1">#</span>
            <input type="text" value={skaterInfo.stn} onChange={e => updateSkaterInfo('stn', e.target.value)} className="bg-transparent outline-none hover:bg-slate-700 px-1 w-8 rounded text-center" />
            <span className="mx-1">|</span>
            <input type="text" value={skaterInfo.noc} onChange={e => updateSkaterInfo('noc', e.target.value)} className="bg-transparent outline-none hover:bg-slate-700 px-1 w-12 rounded text-center" />
            <span className="mx-1">|</span>
            <input type="text" value={skaterInfo.name} onChange={e => updateSkaterInfo('name', e.target.value.replace(/\//g, ' & '))} className="bg-transparent outline-none hover:bg-slate-700 px-1 w-[200px] rounded font-bold" placeholder="Skater Name (optional)" />
          </div>
        </div>
        <div className="flex-1"></div>
        <button onClick={() => setShowBlocker(!showBlocker)} className="text-slate-300 px-4 py-2 hover:bg-slate-700 border border-slate-600 rounded bg-slate-800 mr-2 flex items-center gap-2"><span className="text-lg leading-none">⬛</span> BLOCKER</button>
        <button onClick={() => handleImportFromSupabase()} className="text-slate-300 px-4 py-2 hover:bg-slate-700 border border-slate-600 rounded bg-slate-800 mr-2 flex items-center gap-2"><span className="text-lg leading-none">☁️</span> DB IMPORT</button>
        <button onClick={() => handleNewProgram(true)} className="text-slate-300 px-4 py-2 hover:bg-slate-700 border border-slate-600 rounded bg-slate-800 mr-2 flex items-center gap-2"><span className="text-lg leading-none">📄</span> NEW</button>
        <button onClick={() => setIsInputMode(!isInputMode)} className={`px-5 py-2 border rounded mr-2 flex items-center gap-2 font-bold shadow-md transition-colors ${isInputMode ? 'bg-[#990000] border-[#cc0000]' : 'bg-[#0b5394] border-[#1e768f]'}`}>
          {isInputMode ? '📺 VIDEO' : '⌨️ INPUT'}
        </button>
      </div>

      {/* MAIN LAYOUT */}
      <div className="flex-1 flex overflow-hidden">
        
        {/* LEFT SIDEBAR (Elements) */}
        <div className="w-[380px] bg-[#0c3e4e] border-r-2 border-black flex flex-col shrink-0">
          <div className="flex-1 overflow-y-auto">
            <div className="grid grid-cols-[36px_1fr_40px_36px_36px] text-slate-300 font-semibold h-full">
              {elements.map((el, index) => {
                const hasWarning = el.fall || (el.info && el.info.trim() !== '');
                const isOrangeWarning = isJudgeMode && hasWarning;
                const hidePreloadedValues = blindElementRows.includes(index);

                return (
                <React.Fragment key={el.id}>
                  <div onClick={() => setActiveIndex(index)} className={`flex items-center justify-center border-b border-r border-[#1a5b6e] text-sm cursor-pointer ${activeIndex === index ? 'bg-[#1e768f] text-white' : ''}`}>{String(index + 1).padStart(2, '0')}</div>
                  <div onClick={() => setActiveIndex(index)} className={`flex items-center px-2 border-b border-r border-[#1a5b6e] text-base cursor-pointer ${activeIndex === index ? 'bg-[#1e768f] text-white font-bold' : ''}`}>
                    <input type="text" value={hidePreloadedValues ? '' : el.name} readOnly className={`w-full bg-transparent outline-none placeholder:text-slate-500/50 cursor-pointer ${isOrangeWarning ? 'text-[#ff9900] font-black drop-shadow-[0_0_2px_rgba(0,0,0,0.8)]' : ''}`} placeholder="-" />
                  </div>
                  <div onClick={() => setActiveIndex(index)} className={`flex items-center justify-center border-b border-r border-slate-300 cursor-pointer font-bold text-lg ${!blindElementRows.includes(index) && el.goe !== null ? 'bg-white text-black' : 'bg-[#e0e0e0] text-transparent'}`}>{!blindElementRows.includes(index) && el.goe !== null ? el.goe : '-'}</div>
                  <div onClick={(e) => toggleFall(index, e)} className="flex items-center justify-center border-b border-r border-[#1a5b6e] cursor-pointer hover:bg-slate-700/50">
                    {!hidePreloadedValues && el.fall && <span className="text-red-500 font-black text-xl leading-none">F</span>}
                  </div>
                  <div onClick={() => setActiveIndex(index)} className="flex items-center justify-center border-b border-[#1a5b6e] text-yellow-400 font-mono">
                    <input type="text" value={hidePreloadedValues ? '' : el.info} readOnly className="w-full text-center bg-transparent outline-none cursor-not-allowed text-slate-300" />
                  </div>
                </React.Fragment>
              )})}
            </div>
          </div>
        </div>

        {/* RIGHT AREA (Input / Video / PCS) */}
        <div className="flex-1 flex flex-col bg-black overflow-hidden relative">
          
          {/* ★ NEW: Relative Wrapper for the main panels */}
          <div className="flex-1 relative flex flex-col overflow-hidden">
          
              {/* 1. KEYBOARD INPUT PANEL */}
              <div className={`absolute inset-0 overflow-y-auto bg-[#141414] p-4 flex-col gap-4 ${isInputMode ? 'flex' : 'hidden'}`}>
                <div className="flex justify-between items-center bg-[#222] p-2 rounded border border-slate-700 sticky top-0 z-10 shadow-md shrink-0 mb-2">
                  <div className="flex items-center gap-3">
                    <span className="text-slate-400 font-bold tracking-wider uppercase text-sm">Row {String(activeIndex + 1).padStart(2, '0')}</span>
                    <div className={`text-xl font-mono font-bold bg-black px-4 py-1.5 rounded min-w-[150px] min-h-[40px] flex items-center shadow-inner border border-slate-800 ${isJudgeMode && (elements[activeIndex]?.fall || elements[activeIndex]?.info) ? 'text-[#ff9900]' : 'text-white'}`}>
                      {blindElementRows.includes(activeIndex) ? '' : elements[activeIndex].name}<span className="w-2 h-5 bg-blue-500 animate-pulse ml-1"></span>
                    </div>
                  </div>
                  <button onClick={clearName} className="px-6 py-2 bg-[#7a3333] hover:bg-[#990000] text-white font-bold rounded border border-[#542121] transition-colors shadow-sm tracking-wider">CLEAR</button>
                </div>

                <div className="flex flex-row gap-6 pb-4">
                  <div className="flex-1 flex flex-col gap-5">
                    <div>
                      <h4 className="text-yellow-400 font-bold mb-1 uppercase tracking-wider text-xs">Jumps / Throw Jumps</h4>
                      <div className="grid grid-cols-[35px_repeat(5,1fr)_85px] gap-1">
                        {[ { label: 'T', btns: ['1', '2', '3', '4', '5'], mod: '*' }, { label: 'S', btns: ['1', '2', '3', '4', '5'], mod: '+' }, { label: 'Lo', btns: ['1', '2', '3', '4', '5'], mod: '+COMBO' }, { label: 'F', btns: ['1', '2', '3', '4', '5'], mod: '+SEQ' }, { label: 'Lz', btns: ['1', '2', '3', '4', '5'], mod: '+REP' }, { label: 'A', btns: ['1', '2', '3', '4', 'Th'], mod: '+Eu' }, ].map(row => (
                          <React.Fragment key={row.label}>
                            <button onClick={() => appendToName(row.label)} className="bg-[#2b3036] hover:bg-slate-600 flex items-center justify-center font-bold text-slate-300 border border-slate-700 rounded-sm text-lg active:scale-95 py-2">{row.label}</button>
                            {row.btns.map((btn) => {
                              let val = btn === 'Th' ? 'Th' : `${btn}${row.label}`;
                              let btnClass = btn === 'Th' ? "bg-[#6a327a] text-white py-2 border border-[#522561] text-lg font-bold rounded-sm shadow-sm active:bg-[#4d235c]" : "bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm shadow-sm active:bg-blue-600";
                              return <button key={val} onClick={() => appendToName(val)} className={btnClass}>{btn}</button>
                            })}
                            <button onClick={() => appendToName(row.mod)} className="bg-[#2b5433] text-white py-2 border border-[#3f7a4a] text-lg font-bold rounded-sm shadow-sm active:bg-green-600">{row.mod}</button>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                    <div>
                      <h4 className="text-yellow-400 font-bold mb-1 uppercase tracking-wider text-xs">Spins</h4>
                      <div className="grid grid-cols-[repeat(6,1fr)] grid-rows-2 gap-1">
                        <button onClick={() => appendToName('Sp')} className="bg-slate-700 text-white py-2 border border-slate-500 text-lg font-bold rounded-sm row-span-2 flex items-center justify-center">Sp</button>
                        <button onClick={() => appendToName('F')} className="bg-slate-700 text-white py-2 border border-slate-500 text-lg font-bold rounded-sm">F</button>
                        <button onClick={() => appendToName('C')} className="bg-slate-700 text-white py-2 border border-slate-500 text-lg font-bold rounded-sm">C</button>
                        <button onClick={() => appendToName('P')} className="bg-slate-700 text-white py-2 border border-slate-500 text-lg font-bold rounded-sm">P</button>
                        <div></div>
                        <button onClick={() => appendToName('*')} className="bg-slate-700 text-white py-2 border border-slate-500 text-lg font-bold rounded-sm">*</button>
                        <button onClick={() => appendToName('CSp')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">CSp</button>
                        <button onClick={() => appendToName('SSp')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">SSp</button>
                        <button onClick={() => appendToName('LSp')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">LSp</button>
                        <button onClick={() => appendToName('USp')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">USp</button>
                        <button onClick={() => appendToName('CoSp')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">CoSp</button>
                      </div>
                    </div>
                    <div>
                      <h4 className="text-yellow-400 font-bold mb-1 uppercase tracking-wider text-xs">Step / Choreographic Elements</h4>
                      <div className="grid grid-cols-[repeat(6,1fr)] gap-1">
                        <button onClick={() => appendToName('StSq')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">StSq</button>
                        <div></div>
                        <button onClick={() => appendToName('ChSq')} className="bg-slate-700 text-white py-2 border border-slate-500 text-lg font-bold rounded-sm">ChSq</button>
                        <button onClick={() => appendToName('ChSp')} className="bg-slate-700 text-white py-2 border border-slate-500 text-lg font-bold rounded-sm">ChSp</button>
                        <button onClick={() => appendToName('ChPSp')} className="bg-[#b45f06] border-orange-500 text-white py-2 border text-lg font-bold rounded-sm hover:bg-orange-600">ChPSp</button>
                        <button onClick={() => appendToName('ChPLi')} className="bg-[#b45f06] border-orange-500 text-white py-2 border text-lg font-bold rounded-sm hover:bg-orange-600">ChPLi</button>
                      </div>
                    </div>
                  </div>
                  <div className="flex-1 flex flex-col gap-5">
                    <div>
                      <h4 className="text-yellow-400 font-bold mb-1 uppercase tracking-wider text-xs">Twist Lifts</h4>
                      <div className="grid grid-cols-6 gap-1">
                        {['Tw', '1', '2', '3', '4', '*'].map(tw => {
                          const val = tw === 'Tw' || tw === '*' ? tw : `${tw}Tw`;
                          return <button key={tw} onClick={() => appendToName(val)} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">{tw}</button>;
                        })}
                      </div>
                    </div>
                    <div>
                      <h4 className="text-yellow-400 font-bold mb-1 uppercase tracking-wider text-xs">Lifts</h4>
                      <div className="grid grid-cols-[repeat(6,1fr)] grid-rows-2 gap-1">
                        <button onClick={() => appendToName('Li')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm row-span-2 flex items-center justify-center hover:bg-blue-600">Li</button>
                        <button onClick={() => appendToName('1Li')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">1</button>
                        <button onClick={() => appendToName('2Li')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">2</button>
                        <button onClick={() => appendToName('3Li')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">3</button>
                        <button onClick={() => appendToName('4Li')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">4</button>
                        <button onClick={() => appendToName('*')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">*</button>
                        <button onClick={() => appendToName('5SLi')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">5SLi</button>
                        <button onClick={() => appendToName('5TLi')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">5TLi</button>
                        <button onClick={() => appendToName('5BLi')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">5BLi</button>
                        <button onClick={() => appendToName('5RLi')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">5RLi</button>
                        <button onClick={() => appendToName('5ALi')} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">5ALi</button>
                      </div>
                    </div>
                    <div>
                      <h4 className="text-yellow-400 font-bold mb-1 uppercase tracking-wider text-xs">Death Spirals</h4>
                      <div className="grid grid-cols-6 gap-1">
                        {['Ds', 'BoDs', 'BiDs', 'FoDs', 'FiDs', '*'].map(ds => (<button key={ds} onClick={() => appendToName(ds)} className="bg-[#0c3e4e] text-white py-2 border border-[#1a5b6e] text-lg font-bold rounded-sm hover:bg-blue-600">{ds}</button>))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. VIDEO PANEL */}
              <div className={`absolute inset-0 flex-col bg-black ${!isInputMode ? 'flex' : 'hidden'}`}>
                {!embedUrl ? (
                   <div className="flex-1 flex flex-col items-center justify-center p-8">
                      <div className="text-7xl font-black text-slate-700 tracking-widest opacity-40 mb-8">VIDEO</div>
                      <div className="w-full max-w-lg bg-[#222] p-6 rounded-lg border border-slate-700 shadow-2xl">
                          <label className="block text-yellow-400 font-bold mb-2 uppercase tracking-wider text-sm">Embed Video Source</label>
                          <div className="flex gap-2">
                             <input type="text" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="輸入 URL (如 YouTube, mp4 等)" className="flex-1 bg-black border border-slate-600 text-white px-4 py-3 rounded outline-none focus:border-blue-500" />
                             <button onClick={handleVideoLoad} className="bg-blue-700 hover:bg-blue-600 text-white font-bold px-6 py-3 rounded transition-colors">LOAD</button>
                          </div>
                      </div>
                   </div>
                ) : (
                   <div className="w-full h-full relative group">
                      {embedUrl.match(/\.(jpeg|jpg|gif|png)$/i) || embedUrl.includes(':8080/video') ? (
                         <img src={embedUrl} className="w-full h-full object-contain bg-black" alt="Live Stream" />
                      ) : embedUrl.endsWith('.mp4') ? (
                         <video src={embedUrl} controls autoPlay className="w-full h-full object-contain bg-black"></video>
                      ) : (
                         <iframe src={embedUrl} title="Video Player" frameBorder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen className="w-full h-full border-none bg-black"></iframe>
                      )}
                      <div className="absolute top-4 left-4 flex gap-2 z-10 opacity-30 group-hover:opacity-100 transition-opacity">
                        <button onClick={() => setEmbedUrl('')} className="bg-black/80 text-white px-4 py-2 rounded border border-slate-600 hover:bg-red-800 transition-colors font-bold text-sm">✕ CLOSE</button>
                      </div>
                   </div>
                )}
                <div className="absolute top-4 right-6 bg-black/70 px-4 py-2 rounded text-blue-400 font-bold border border-slate-700 shadow-md pointer-events-none z-10">Current: Row {activeIndex + 1}</div>
              </div>

              {/* 3. ★ NEW: INLINE PCS EDITOR PANEL */}
              <div className={`absolute inset-0 bg-[#111] z-30 flex flex-col ${isPcsPanelOpen ? 'flex' : 'hidden'}`}>
                 
                 {/* Top Navigation Tabs */}
                 <div className="flex h-14 shrink-0">
                   <button onClick={() => { setActivePcsCategory('composition'); setActiveModalField('overall'); }} className={`flex-1 font-black tracking-widest text-lg transition-colors ${activePcsCategory === 'composition' ? 'bg-[#0b5394] text-white shadow-[0_4px_10px_rgba(11,83,148,0.5)]' : 'bg-[#1a1a1a] text-slate-500 border-b border-black hover:bg-[#222]'}`}>COMPOSITION</button>
                   <button onClick={() => { setActivePcsCategory('presentation'); setActiveModalField('overall'); }} className={`flex-1 font-black tracking-widest text-lg transition-colors ${activePcsCategory === 'presentation' ? 'bg-[#990000] text-white shadow-[0_4px_10px_rgba(153,0,0,0.5)]' : 'bg-[#1a1a1a] text-slate-500 border-b border-black hover:bg-[#222]'}`}>PRESENTATION</button>
                   <button onClick={() => { setActivePcsCategory('skatingSkills'); setActiveModalField('overall'); }} className={`flex-1 font-black tracking-widest text-lg transition-colors ${activePcsCategory === 'skatingSkills' ? 'bg-[#b45f06] text-white shadow-[0_4px_10px_rgba(180,95,6,0.5)]' : 'bg-[#1a1a1a] text-slate-500 border-b border-black hover:bg-[#222]'}`}>SKATING SKILLS</button>
                   <button onClick={() => setIsPcsPanelOpen(false)} className="w-16 bg-slate-800 text-slate-400 hover:text-white hover:bg-red-800 font-bold text-xl flex items-center justify-center transition-colors">✕</button>
                 </div>

                 {/* Main Panel Area */}
                 <div className="flex flex-1 overflow-hidden">
                   
                   {/* Left: Criteria List */}
                   <div className="w-1/2 p-6 border-r border-slate-700 bg-[#222] flex flex-col">
                     <h3 className="text-yellow-400 font-bold mb-3 uppercase tracking-wide border-b border-slate-600 pb-2 flex justify-between">
                       <span>ISU Criteria</span>
                       <span className="text-slate-400">Score</span>
                     </h3>
                     <div className="flex-1 space-y-2 overflow-y-auto pr-2 custom-scrollbar">
                        <div onClick={() => setActiveModalField('overall')} className={`p-3 rounded border-2 cursor-pointer flex justify-between items-center transition-colors mb-4 shadow-md ${activeModalField === 'overall' ? (activePcsCategory === 'composition' ? 'bg-[#0b5394] border-[#4fa3e3]' : activePcsCategory === 'presentation' ? 'bg-[#990000] border-[#ff4d4d]' : 'bg-[#b45f06] border-[#ff9933]') : 'bg-[#333] border-slate-600 hover:bg-[#444]'}`}>
                          <span className="font-black text-white tracking-widest uppercase">Overall Score</span>
                          <span className={`text-2xl font-mono px-3 py-1 rounded bg-black/50 ${activeModalField === 'overall' ? 'text-white' : 'text-slate-300'}`}>{blindPcsFields.includes(`${activePcsCategory}:overall`) || !pcs[activePcsCategory] ? '-' : pcs[activePcsCategory]}</span>
                        </div>
                        {pcsCriteria[activePcsCategory]?.map((criterion, idx) => (
                          <div key={idx} onClick={() => setActiveModalField(idx)} className={`p-3 rounded border cursor-pointer flex justify-between items-center transition-colors ${activeModalField === idx ? 'bg-slate-700 border-yellow-500' : 'bg-[#2a2a2a] border-slate-700 hover:bg-[#333]'}`}>
                            <span className="text-slate-300 text-sm leading-snug w-[75%] pr-2">{criterion}</span>
                            <span className={`text-xl font-mono px-3 py-1 rounded text-center min-w-[70px] ${!blindPcsFields.includes(`${activePcsCategory}:${idx}`) && pcsSubScores[activePcsCategory][idx] !== null ? 'bg-slate-900 text-yellow-400' : 'bg-slate-800 text-slate-500'}`}>{!blindPcsFields.includes(`${activePcsCategory}:${idx}`) && pcsSubScores[activePcsCategory][idx] !== null ? pcsSubScores[activePcsCategory][idx] : '-.--'}</span>
                          </div>
                        ))}
                     </div>
                     <div className="mt-4 p-3 bg-black/50 border border-slate-700 rounded flex justify-between items-center text-slate-400">
                       <span className="text-sm font-bold uppercase tracking-wider">Calculated Avg.</span>
                       <span className="text-2xl font-mono text-blue-400">{calculatedAvg}</span>
                     </div>
                   </div>

                   {/* Right: Keypad */}
                   <div className="w-1/2 p-6 bg-[#111] flex flex-col justify-center gap-6 relative">
                      <div className="absolute top-4 right-6 text-slate-500 font-mono text-sm">Editing: {activeModalField === 'overall' ? 'OVERALL' : `Criterion #${activeModalField + 1}`}</div>
                      <div className="flex justify-center gap-4">
                        {['.25', '.50', '.75', '.00'].map(dec => (<button key={dec} onClick={() => handleModalDecimalClick(dec)} className="flex-1 py-4 bg-slate-800 text-blue-300 text-2xl font-bold rounded hover:bg-slate-700 border border-slate-600 active:bg-blue-900 transition-colors shadow-sm">{dec}</button>))}
                      </div>
                      <div className="flex flex-col gap-4">
                        <div className="flex justify-between gap-2">
                          {[0, 1, 2, 3, 4, 5].map(num => (<button key={num} onClick={() => handleModalNumberClick(num)} className="flex-1 py-4 bg-[#2b3036] text-white text-3xl font-bold rounded hover:bg-[#3b424a] border border-black active:bg-slate-600 transition-colors shadow-sm">{num}</button>))}
                        </div>
                        <div className="flex justify-between gap-2">
                          {[6, 7, 8, 9, 10].map(num => (<button key={num} onClick={() => handleModalNumberClick(num)} className="flex-1 py-4 bg-[#2b3036] text-white text-3xl font-bold rounded hover:bg-[#3b424a] border border-black active:bg-slate-600 transition-colors shadow-sm">{num}</button>))}
                        </div>
                      </div>
                      <div className="flex gap-4 mt-6">
                         <button onClick={() => setIsPcsPanelOpen(false)} className="flex-1 py-4 bg-slate-700 text-white font-bold text-xl tracking-widest rounded hover:bg-slate-600 transition-colors shadow-lg border border-slate-500">DONE / CLOSE</button>
                      </div>
                   </div>
                 </div>

              </div>

          </div> {/* End Relative Wrapper */}

          {/* GOE Buttons (Always visible at bottom) */}
          <div className="h-16 flex bg-[#1a1a1a] p-1 gap-1 shrink-0 z-20 shadow-[0_-5px_15px_rgba(0,0,0,0.5)]">
            {goeButtons.map((btn) => {
              const isSelected = !blindElementRows.includes(activeIndex) && elements[activeIndex].goe === btn;
              let btnClass;
              if (btn < 0) {
                btnClass = isSelected ? "bg-[#e0a8a8] text-[#542121] border-[#7a3333] hover:bg-[#f0b8b8]" : "bg-[#542121] text-[#e0a8a8] border-[#7a3333] hover:bg-[#6e2b2b]";
              } else if (btn === 0) {
                btnClass = isSelected ? "bg-[#e8d99e] text-[#756627] border-[#9c8936] hover:bg-[#f0e1a8]" : "bg-[#756627] text-[#e8d99e] border-[#9c8936] hover:bg-[#8f7d31]";
              } else {
                btnClass = isSelected ? "bg-[#a8e0b6] text-[#2b5433] border-[#3f7a4a] hover:bg-[#b8e8c0]" : "bg-[#2b5433] text-[#a8e0b6] border-[#3f7a4a] hover:bg-[#386e42]";
              }
              return <button key={`goe-${btn}`} onClick={() => handleGoeClick(btn)} className={`flex-1 flex items-center justify-center text-3xl font-medium border-2 rounded-sm active:scale-95 ${btnClass}`}>{btn > 0 ? `+${btn}` : btn}</button>;
            })}
          </div>

          {/* PCS Buttons & Action Buttons (Always visible at bottom) */}
          <div className="h-24 flex bg-[#2a2a2a] p-1 gap-2 shrink-0 items-center justify-between">
            <div className="flex gap-2 h-full py-1">
              {['composition', 'presentation', 'skatingSkills'].map((key) => {
                const config = { composition: { bg: '#0b5394', label: 'COMPOSITION' }, presentation: { bg: '#990000', label: 'PRESENTATION' }, skatingSkills: { bg: '#b45f06', label: 'SKATING SKILLS' } }[key];
                return (
                  <div key={key} className={`flex h-full border-2 shadow-sm rounded-sm overflow-hidden cursor-pointer active:scale-95 transition-all ${isPcsPanelOpen && activePcsCategory === key ? 'border-white scale-[1.02]' : 'border-slate-600'}`} onClick={() => openPcsModal(key)}>
                    <div style={{ backgroundColor: config.bg }} className="text-white px-3 flex items-center font-bold text-sm writing-vertical">{config.label}</div>
                    <div style={{ color: config.bg }} className="w-24 bg-white flex items-center justify-center font-bold text-3xl outline-none">{blindPcsFields.includes(`${key}:overall`) || !pcs[key] ? '-' : pcs[key]}</div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center h-[90%] gap-1 mr-1">
              <button onClick={submitScoresToBackend} className={`h-full px-6 flex flex-col items-center justify-center font-bold text-sm rounded-sm border-2 transition-colors ${isSent ? 'bg-[#3b6b3b] text-white border-[#549954]' : 'bg-slate-600 text-slate-300 border-slate-500 hover:bg-green-700 hover:text-white hover:border-green-500'}`}>
                <span className="text-xl leading-none mb-1">{isSent ? '☑' : '☐'}</span>{isSent ? 'MARKS SENT' : 'SEND MARKS'}
              </button>
              <button onClick={handleNextSkater} className="h-full px-6 flex flex-col items-center justify-center font-bold text-sm rounded-sm border-2 bg-[#0b5394] text-white border-[#1e768f] hover:bg-[#093e6e] transition-colors">
                <span className="text-xl leading-none mb-1">⏭</span>NEXT
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
