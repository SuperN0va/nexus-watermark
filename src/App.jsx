import React, { useState, useRef, useEffect } from 'react';
import { Upload, Image as ImageIcon, Download, X, AlertCircle, Type, Layers, ShieldCheck, Grid, EyeOff, Info, RotateCw, HelpCircle, CheckCircle, Copy } from 'lucide-react';

const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20MB

// --- 自定义配置 ---
const DEFAULT_AVATAR = "/author-avatar.png"; 

export default function App() {
  const [baseImage, setBaseImage] = useState(null);
  const [watermarkImage, setWatermarkImage] = useState(null);
  const [baseDimensions, setBaseDimensions] = useState({ width: 0, height: 0 });
  const [watermarkConfig, setWatermarkConfig] = useState({
    x: 0,
    y: 0,
    scale: 0.3,
    opacity: 0.8,
    rotation: 0,
  });
  
  const [isTiled, setIsTiled] = useState(false); 
  const [hiddenText, setHiddenText] = useState(''); 
  const [tiledPreviewUrl, setTiledPreviewUrl] = useState(null);
  
  const [avatarImage, setAvatarImage] = useState(DEFAULT_AVATAR);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [errorMsg, setErrorMsg] = useState('');
  const [isExporting, setIsExporting] = useState(false);

  // 成功弹窗状态
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [lastExtractionKey, setLastExtractionKey] = useState("");

  const containerRef = useRef(null);
  const baseImgRef = useRef(null);
  const watermarkImgRef = useRef(null);

  // --- 基础上传逻辑 ---
  const handleBaseUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > MAX_FILE_SIZE) {
      setErrorMsg(`警告：文件过大 (限20MB)。当前: ${(file.size / 1024 / 1024).toFixed(2)}MB`);
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        setBaseDimensions({ width: img.width, height: img.height });
        setBaseImage(event.target.result);
        setErrorMsg('');
        setWatermarkConfig(prev => ({ ...prev, x: 0, y: 0, rotation: 0 }));
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  };

  const handleWatermarkUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.type.match('image.*')) {
      setErrorMsg('错误：无效的文件格式');
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      setWatermarkImage(event.target.result);
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        setWatermarkConfig(prev => ({
          ...prev,
          x: rect.width / 2 - 50,
          y: rect.height / 2 - 50,
          rotation: 0
        }));
      }
    };
    reader.readAsDataURL(file);
  };
  
  // --- 生成旋转后的水印贴图 (预览专用) ---
  useEffect(() => {
    if (!isTiled || !watermarkImage) {
      setTiledPreviewUrl(null);
      return;
    }

    const generateRotatedTile = async () => {
      const img = new Image();
      img.src = watermarkImage;
      await new Promise(resolve => { img.onload = resolve; });

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');

      const maxPreviewSize = 300; 
      let drawWidth = img.width;
      let drawHeight = img.height;
      
      if (drawWidth > maxPreviewSize || drawHeight > maxPreviewSize) {
        const ratio = Math.min(maxPreviewSize / drawWidth, maxPreviewSize / drawHeight);
        drawWidth *= ratio;
        drawHeight *= ratio;
      }

      const angleInRad = (watermarkConfig.rotation * Math.PI) / 180;
      const absCos = Math.abs(Math.cos(angleInRad));
      const absSin = Math.abs(Math.sin(angleInRad));
      
      const newWidth = drawWidth * absCos + drawHeight * absSin;
      const newHeight = drawWidth * absSin + drawHeight * absCos;

      canvas.width = newWidth;
      canvas.height = newHeight;

      ctx.translate(newWidth / 2, newHeight / 2);
      ctx.rotate(angleInRad);
      ctx.drawImage(img, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);

      setTiledPreviewUrl(canvas.toDataURL());
    };

    generateRotatedTile();
  }, [watermarkImage, watermarkConfig.rotation, isTiled]);

  // --- 拖拽逻辑 ---
  const handleMouseDown = (e) => {
    if (!watermarkImage || isTiled) return;
    e.preventDefault();
    setIsDragging(true);
    const clientX = e.clientX || e.touches?.[0]?.clientX;
    const clientY = e.clientY || e.touches?.[0]?.clientY;
    setDragOffset({
      x: clientX - watermarkConfig.x,
      y: clientY - watermarkConfig.y
    });
  };

  const handleMouseMove = (e) => {
    if (!isDragging || !containerRef.current || isTiled) return;
    e.preventDefault();
    const clientX = e.clientX || e.touches?.[0]?.clientX;
    const clientY = e.clientY || e.touches?.[0]?.clientY;
    let newX = clientX - dragOffset.x;
    let newY = clientY - dragOffset.y;
    setWatermarkConfig(prev => ({ ...prev, x: newX, y: newY }));
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mouseup', handleMouseUp);
      window.addEventListener('touchend', handleMouseUp);
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('touchmove', handleMouseMove, { passive: false });
    }
    return () => {
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchend', handleMouseUp);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('touchmove', handleMouseMove);
    };
  }, [isDragging, dragOffset]);

  // --- LSB 隐形水印逻辑 ---
  const embedHiddenWatermark = (ctx, width, height, text) => {
    if (!text) return 0;
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    const encoder = new TextEncoder();
    const uint8Array = encoder.encode(text);
    let binaryString = "";
    for (let i = 0; i < uint8Array.length; i++) {
      binaryString += uint8Array[i].toString(2).padStart(8, "0");
    }
    binaryString += "00000000"; // 结束符
    const keyLength = binaryString.length; // 记录总长度作为密钥

    let binaryIndex = 0;
    for (let i = 0; i < data.length; i += 4) {
      for (let j = 0; j < 3; j++) {
        const bit = parseInt(binaryString[binaryIndex], 10);
        data[i + j] = (data[i + j] & 254) | bit;
        binaryIndex++;
        if (binaryIndex >= binaryString.length) binaryIndex = 0; 
      }
    }
    ctx.putImageData(imageData, 0, 0);
    return keyLength;
  };

  // --- 导出逻辑 ---
  const handleExport = async () => {
    if (!baseImage || !baseImgRef.current || !containerRef.current) return;
    setIsExporting(true);
    let generatedKey = 0;

    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      canvas.width = baseDimensions.width;
      canvas.height = baseDimensions.height;

      // 1. 绘制底图
      const img = new Image();
      img.src = baseImage;
      await new Promise(resolve => { img.onload = resolve; });
      ctx.drawImage(img, 0, 0, baseDimensions.width, baseDimensions.height);

      // 2. 绘制可见水印
      if (watermarkImage) {
        const wmImg = new Image();
        wmImg.src = watermarkImage;
        await new Promise(resolve => { wmImg.onload = resolve; });

        ctx.globalAlpha = watermarkConfig.opacity;

        if (isTiled) {
          // --- 平铺模式 ---
          const tileCanvas = document.createElement('canvas');
          const tileCtx = tileCanvas.getContext('2d');
          
          const angleInRad = (watermarkConfig.rotation * Math.PI) / 180;
          const absCos = Math.abs(Math.cos(angleInRad));
          const absSin = Math.abs(Math.sin(angleInRad));
          
          const targetWmWidth = baseDimensions.width * watermarkConfig.scale;
          const wmAspect = wmImg.width / wmImg.height;
          const targetWmHeight = targetWmWidth / wmAspect;

          const boundingW = targetWmWidth * absCos + targetWmHeight * absSin;
          const boundingH = targetWmWidth * absSin + targetWmHeight * absCos;

          tileCanvas.width = boundingW;
          tileCanvas.height = boundingH;

          tileCtx.translate(boundingW / 2, boundingH / 2);
          tileCtx.rotate(angleInRad);
          tileCtx.drawImage(wmImg, -targetWmWidth/2, -targetWmHeight/2, targetWmWidth, targetWmHeight);

          const pattern = ctx.createPattern(tileCanvas, 'repeat');
          ctx.fillStyle = pattern;
          ctx.fillRect(0, 0, canvas.width, canvas.height);

        } else {
          // --- 单图模式 ---
          const containerRect = containerRef.current.getBoundingClientRect();
          const scaleRatio = baseDimensions.width / containerRect.width;

          const realWmWidth = baseDimensions.width * watermarkConfig.scale;
          const wmAspect = wmImg.width / wmImg.height;
          const realWmHeight = realWmWidth / wmAspect;
          
          const realX = watermarkConfig.x * scaleRatio;
          const realY = watermarkConfig.y * scaleRatio;

          ctx.save();
          const centerX = realX + realWmWidth / 2;
          const centerY = realY + realWmHeight / 2;
          
          ctx.translate(centerX, centerY);
          ctx.rotate((watermarkConfig.rotation * Math.PI) / 180);
          ctx.drawImage(wmImg, -realWmWidth / 2, -realWmHeight / 2, realWmWidth, realWmHeight);
          ctx.restore();
        }
      }

      // 3. 写入隐形水印
      if (hiddenText.trim() !== "") {
        ctx.globalAlpha = 1.0;
        generatedKey = embedHiddenWatermark(ctx, baseDimensions.width, baseDimensions.height, hiddenText);
      }

      const link = document.createElement('a');
      link.download = `SecureMark_${Date.now()}.png`;
      link.href = canvas.toDataURL('image/png', 1.0);
      link.click();

      // 显示成功弹窗 (如果打了隐形水印)
      if (generatedKey > 0) {
        setLastExtractionKey(generatedKey);
        setShowSuccessModal(true);
      }

    } catch (err) {
      console.error(err);
      setErrorMsg("内存不足，请尝试处理较小的图片");
    } finally {
      setIsExporting(false);
    }
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(lastExtractionKey);
  };

  const Corner = ({ className }) => (
    <div className={`absolute w-3 h-3 border-cyan-500/80 ${className}`} />
  );

  return (
    <div className="min-h-screen bg-black text-cyan-50 font-sans selection:bg-cyan-500/30 selection:text-cyan-200 overflow-x-hidden relative flex flex-col">
      
      {/* 动态背景 */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="absolute inset-0 bg-[linear-gradient(rgba(18,18,18,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.06),rgba(0,255,0,0.02),rgba(0,0,255,0.06))] z-10 bg-[length:100%_4px,3px_100%] pointer-events-none" />
        <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] bg-cyan-900/10 blur-[150px] rounded-full mix-blend-screen animate-pulse" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-blue-900/10 blur-[150px] rounded-full mix-blend-screen animate-pulse" style={{animationDelay: '2s'}}/>
      </div>

      {/* 成功弹窗 Modal */}
      {showSuccessModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-gray-950 border border-cyan-500/50 rounded-xl p-6 max-w-md w-full shadow-[0_0_50px_rgba(6,182,212,0.2)] relative">
            <button onClick={() => setShowSuccessModal(false)} className="absolute top-4 right-4 text-gray-500 hover:text-white">
              <X size={20}/>
            </button>
            
            <div className="flex flex-col items-center text-center">
              <div className="w-12 h-12 bg-green-500/20 rounded-full flex items-center justify-center mb-4">
                <CheckCircle size={28} className="text-green-400" />
              </div>
              <h3 className="text-xl font-bold text-white mb-2">处理完成 / SUCCESS</h3>
              <p className="text-sm text-gray-400 mb-6">图片已自动开始下载。由于您添加了隐形水印，请务必保存以下解密密钥。</p>
              
              <div className="w-full bg-black border border-cyan-900/50 rounded-lg p-4 mb-6">
                <p className="text-[10px] text-cyan-600 uppercase tracking-wider mb-2">EXTRACTION KEY (BIT LENGTH)</p>
                <div className="flex items-center justify-between">
                  <span className="text-2xl font-mono font-bold text-cyan-400 tracking-widest">{lastExtractionKey}</span>
                  <button onClick={copyToClipboard} className="p-2 hover:bg-cyan-900/30 rounded text-cyan-600 hover:text-cyan-300 transition-colors" title="复制">
                    <Copy size={18}/>
                  </button>
                </div>
              </div>

              <div className="text-[10px] text-gray-600 bg-gray-900/50 p-3 rounded text-left w-full border-l-2 border-yellow-600">
                <strong className="text-yellow-600">注意：</strong> 此水印为 <b>Web LSB</b> 模式。若使用本地客户端提取，请务必勾选 <b>[x] 网页兼容模式</b>。
              </div>
              
              <button onClick={() => setShowSuccessModal(false)} className="mt-6 w-full bg-cyan-900/30 hover:bg-cyan-900/50 border border-cyan-500/30 text-cyan-400 py-2 rounded-lg text-sm font-bold transition-all">
                关闭 / CLOSE
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="border-b border-cyan-900/30 bg-black/80 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-4">
            {/* Logo */}
            <div className="relative group cursor-default">
               <div className="absolute -inset-1 bg-cyan-500/20 rounded-full blur-md opacity-0 group-hover:opacity-100 transition-opacity duration-500"></div>
               <div className="bg-black border border-cyan-500/50 p-2.5 relative rounded-xl shadow-[0_0_15px_rgba(6,182,212,0.15)] group-hover:border-cyan-400 transition-colors">
                  <Layers size={26} className="text-cyan-400" strokeWidth={2.5} />
               </div>
            </div>
            
            <div className="flex flex-col">
              <h1 className="text-2xl font-black italic tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-cyan-200 via-cyan-400 to-blue-500 drop-shadow-[0_0_10px_rgba(34,211,238,0.5)]" style={{fontFamily: 'Arial, sans-serif'}}>
                NEXUS<span className="text-white not-italic mx-2 text-lg font-light">|</span>智能水印工具
              </h1>
              <div className="flex items-center gap-2">
                <span className="h-[1px] w-8 bg-cyan-700"></span>
                <span className="text-[10px] text-cyan-600 tracking-[0.3em] uppercase">Visual Synthesis Unit</span>
              </div>
            </div>
          </div>
          
          {/* 右侧作者信息 */}
          <div className="hidden md:flex items-center gap-6">
             <div className="flex items-center gap-2 px-3 py-1 border border-cyan-900/50 rounded-full bg-cyan-950/20">
               <ShieldCheck size={14} className="text-cyan-500" />
               <span className="text-xs text-cyan-600">本地安全处理</span>
             </div>
             <div className="flex items-center gap-2 border-l border-cyan-900 pl-4">
               <div className="text-right">
                 <div className="text-[10px] text-gray-500 uppercase tracking-wider">作者</div>
                 <div className="text-sm font-bold text-cyan-400 flex items-center justify-end gap-1">
                    @鬼灯满月
                 </div>
               </div>
               <div className="relative group cursor-default">
                  {!avatarLoadFailed ? (
                    <img 
                      src={DEFAULT_AVATAR} 
                      onError={() => setAvatarLoadFailed(true)} 
                      alt="avatar" 
                      className="w-8 h-8 rounded-full object-cover border border-cyan-400 shadow-[0_0_10px_rgba(6,182,212,0.5)] transition-all" 
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-cyan-600 to-purple-600 border border-cyan-400 shadow-[0_0_10px_rgba(6,182,212,0.5)] flex items-center justify-center"></div>
                  )}
               </div>
             </div>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl mx-auto p-4 lg:p-8 w-full flex flex-col lg:flex-row gap-8 relative z-10">
        
        {/* 左侧控制面板 */}
        <div className="w-full lg:w-80 flex-shrink-0 space-y-5 bg-gray-900/40 p-5 rounded-xl border border-cyan-900/30 backdrop-blur-sm h-fit shadow-2xl">
          {errorMsg && (
            <div className="bg-red-500/10 border border-red-500/50 text-red-300 p-3 flex items-start gap-2 text-xs rounded animate-pulse">
              <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
              <span>{errorMsg}</span>
              <button onClick={() => setErrorMsg('')} className="ml-auto hover:text-white"><X size={14}/></button>
            </div>
          )}

          {/* 1. 上传底图 */}
          <div className="space-y-3">
            <h2 className="text-xs font-bold text-cyan-400 flex items-center gap-2 uppercase tracking-wider">
              <span className="text-cyan-700">01</span> 上传原图
            </h2>
            <div className="relative group overflow-hidden rounded-lg transition-all hover:shadow-[0_0_15px_rgba(6,182,212,0.15)]">
              <input 
                type="file" 
                accept="image/png, image/jpeg, image/jpg, image/webp"
                onChange={handleBaseUpload}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
              />
              <div className={`border border-dashed transition-all p-6 flex flex-col items-center justify-center min-h-[100px]
                ${baseImage 
                  ? 'border-cyan-500 bg-cyan-950/20' 
                  : 'border-gray-700 hover:border-cyan-500/50 hover:bg-gray-800'
                } rounded-lg`}
              >
                {baseImage ? (
                  <div className="text-center">
                    <p className="text-cyan-300 font-bold text-sm">图像已加载</p>
                    <p className="text-[10px] text-cyan-600 mt-1 font-mono">{baseDimensions.width} x {baseDimensions.height}</p>
                  </div>
                ) : (
                  <>
                    <Upload className="text-gray-500 mb-2 group-hover:text-cyan-400 transition-colors" size={20} />
                    <span className="text-xs text-gray-400 group-hover:text-cyan-300">点击上传或拖拽</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 2. 上传水印 */}
          <div className={`space-y-3 transition-all duration-300 ${!baseImage ? 'opacity-30 pointer-events-none' : 'opacity-100'}`}>
            <h2 className="text-xs font-bold text-cyan-400 flex items-center gap-2 uppercase tracking-wider">
              <span className="text-cyan-700">02</span> 添加水印
            </h2>
            <div className="relative group">
              <input 
                type="file" 
                accept="image/png, image/webp, image/svg+xml"
                onChange={handleWatermarkUpload}
                disabled={!baseImage}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
              />
              <div className="border border-gray-700 bg-black/40 p-3 rounded-lg flex items-center gap-3 hover:border-cyan-600 transition-colors group-hover:bg-gray-900">
                 <div className="w-10 h-10 bg-gray-800 border border-gray-700 rounded flex items-center justify-center overflow-hidden">
                    {watermarkImage ? <img src={watermarkImage} alt="wm" className="w-full h-full object-contain" /> : <Type size={16} className="text-gray-500"/>}
                 </div>
                 <div className="flex-1">
                    <p className="text-xs text-gray-300 font-medium">{watermarkImage ? '水印已加载' : '选择水印图片'}</p>
                    <p className="text-[10px] text-gray-600">支持 PNG / WEBP 透明通道</p>
                 </div>
              </div>
            </div>
          </div>

          {/* 3. 调整参数 */}
          <div className={`space-y-5 pt-4 border-t border-cyan-900/20 transition-all duration-300 ${!watermarkImage ? 'opacity-30 pointer-events-none' : 'opacity-100'}`}>
            <div className="flex items-center justify-between group bg-black/20 p-2 rounded-lg border border-transparent hover:border-cyan-900/30 transition-colors">
              <div className="flex items-center gap-2 text-xs text-cyan-300">
                <Grid size={14} className={isTiled ? "text-cyan-400" : "text-gray-600"} />
                <span>全屏平铺模式</span>
              </div>
              <button 
                onClick={() => setIsTiled(!isTiled)}
                className={`w-9 h-5 rounded-full relative transition-colors ${isTiled ? 'bg-cyan-600' : 'bg-gray-700'}`}
              >
                <div className={`absolute top-1 left-1 w-3 h-3 bg-white rounded-full transition-transform ${isTiled ? 'translate-x-4' : 'translate-x-0'}`}></div>
              </button>
            </div>

            <div className="space-y-4 px-1">
              <div className="space-y-2">
                <div className="flex justify-between text-[10px] text-cyan-600 font-mono tracking-wider">
                  <span>大小 / SIZE</span>
                  <span>{(watermarkConfig.scale * 100).toFixed(0)}%</span>
                </div>
                <input 
                  type="range" 
                  min="0.05" 
                  max="1.5" 
                  step="0.01" 
                  value={watermarkConfig.scale}
                  onChange={(e) => setWatermarkConfig({...watermarkConfig, scale: parseFloat(e.target.value)})}
                  className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-cyan-500 hover:accent-cyan-400"
                />
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-[10px] text-cyan-600 font-mono tracking-wider">
                  <span>透明度 / OPACITY</span>
                  <span>{(watermarkConfig.opacity * 100).toFixed(0)}%</span>
                </div>
                <input 
                  type="range" 
                  min="0" 
                  max="1" 
                  step="0.05" 
                  value={watermarkConfig.opacity}
                  onChange={(e) => setWatermarkConfig({...watermarkConfig, opacity: parseFloat(e.target.value)})}
                  className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-cyan-500 hover:accent-cyan-400"
                />
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-[10px] text-cyan-600 font-mono tracking-wider">
                  <span className="flex items-center gap-1"><RotateCw size={10}/> 旋转角度 / ROTATION</span>
                  <span>{watermarkConfig.rotation}°</span>
                </div>
                <input 
                  type="range" 
                  min="-180" 
                  max="180" 
                  step="1" 
                  value={watermarkConfig.rotation}
                  onChange={(e) => setWatermarkConfig({...watermarkConfig, rotation: parseInt(e.target.value)})}
                  className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-purple-500 hover:accent-purple-400"
                />
                <div className="flex justify-end">
                   <button onClick={() => setWatermarkConfig(prev => ({...prev, rotation: 0}))} className="text-[10px] text-gray-500 hover:text-cyan-400 underline decoration-gray-700 hover:decoration-cyan-400">重置角度</button>
                </div>
              </div>
            </div>
          </div>

          {/* 4. 隐形水印 */}
          <div className={`space-y-3 pt-4 border-t border-cyan-900/20 transition-all ${!baseImage ? 'opacity-30 pointer-events-none' : 'opacity-100'}`}>
            <div className="flex items-center gap-2">
               <h2 className="text-xs font-bold text-gray-400 flex items-center gap-2">
                 <EyeOff size={14} /> 隐形版权 (Invisible LSB)
               </h2>
               <div className="relative group cursor-help">
                 <HelpCircle size={14} className="text-gray-500 hover:text-cyan-400 transition-colors"/>
                 <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-48 bg-black/95 border border-cyan-500/50 text-cyan-100 text-[10px] p-2 rounded shadow-[0_0_15px_rgba(6,182,212,0.3)] opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50 backdrop-blur-md">
                   将版权信息编码为二进制数据，分散写入图片像素的最低位。Web端使用 LSB 模式。
                   <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-black border-b border-r border-cyan-500/50 rotate-45"></div>
                 </div>
               </div>
            </div>
            <div className="relative">
              <input 
                type="text" 
                value={hiddenText}
                onChange={(e) => setHiddenText(e.target.value)}
                placeholder="©2025 Copyright Text"
                className="w-full bg-black/50 border border-gray-700 rounded px-3 py-2 text-xs text-gray-300 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/50 placeholder-gray-700 font-mono transition-all"
              />
            </div>
          </div>

          {/* 导出按钮 */}
          <div className={`pt-2 transition-all ${!baseImage ? 'opacity-30 pointer-events-none' : 'opacity-100'}`}>
             <button 
              onClick={handleExport}
              disabled={isExporting}
              className="w-full relative overflow-hidden group bg-gradient-to-r from-cyan-900 to-blue-900 hover:from-cyan-700 hover:to-blue-700 border border-cyan-500/30 text-white font-bold py-3 px-4 rounded-lg shadow-[0_0_20px_rgba(6,182,212,0.1)] flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
             >
               <div className="absolute top-0 -left-[100%] w-full h-full bg-gradient-to-r from-transparent via-white/10 to-transparent group-hover:animate-[shimmer_1.5s_infinite]"></div>

               {isExporting ? (
                 <div className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full"></div>
               ) : (
                 <Download size={16} className="text-cyan-300" />
               )}
               <span className="tracking-wider text-sm">{isExporting ? '处理中...' : '导出高清图片'}</span>
             </button>
          </div>

        </div>

        {/* 右侧：工作区 */}
        <div className="flex-1 relative min-h-[500px] flex items-center justify-center bg-gray-950 border border-cyan-900/20 rounded-xl overflow-hidden shadow-2xl group">
          
          <Corner className="top-3 left-3 border-t-2 border-l-2" />
          <Corner className="top-3 right-3 border-t-2 border-r-2" />
          <Corner className="bottom-3 left-3 border-b-2 border-l-2" />
          <Corner className="bottom-3 right-3 border-b-2 border-r-2" />
          
          <div className="absolute top-3 left-1/2 -translate-x-1/2 flex gap-1.5 opacity-30">
             {[...Array(12)].map((_,i) => <div key={i} className="w-1 h-1 bg-cyan-500 rounded-full"></div>)}
          </div>

          <div className="absolute inset-0 z-0 opacity-10"
               style={{
                 backgroundImage: 'linear-gradient(#06b6d4 1px, transparent 1px), linear-gradient(90deg, #06b6d4 1px, transparent 1px)',
                 backgroundSize: '40px 40px'
               }}>
          </div>

          {!baseImage ? (
            <div className="relative z-10 text-cyan-800/50 flex flex-col items-center">
              <ImageIcon size={80} strokeWidth={0.5} className="mb-4" />
              <p className="text-xs font-light tracking-[0.5em] uppercase">等待信号输入</p>
            </div>
          ) : (
            <div 
              ref={containerRef}
              className="relative z-20 shadow-2xl max-w-full transition-transform duration-200"
              style={{ maxHeight: '80vh' }}
            >
              <img 
                ref={baseImgRef}
                src={baseImage} 
                alt="Base" 
                className="max-w-full max-h-[80vh] object-contain block pointer-events-none select-none"
                draggable={false}
              />

              {watermarkImage && (
                isTiled ? (
                  <div 
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      backgroundImage: tiledPreviewUrl ? `url(${tiledPreviewUrl})` : 'none',
                      backgroundRepeat: 'repeat',
                      backgroundSize: `${watermarkConfig.scale * 100}% auto`,
                      opacity: watermarkConfig.opacity
                    }}
                  />
                ) : (
                  <div
                    className="absolute cursor-move group/wm origin-center"
                    onMouseDown={handleMouseDown}
                    onTouchStart={handleMouseDown}
                    style={{
                      left: watermarkConfig.x,
                      top: watermarkConfig.y,
                      width: `${watermarkConfig.scale * 100}%`,
                      opacity: watermarkConfig.opacity,
                      transform: `rotate(${watermarkConfig.rotation}deg)`,
                      touchAction: 'none'
                    }}
                  >
                    <img 
                      ref={watermarkImgRef}
                      src={watermarkImage} 
                      alt="Watermark" 
                      className="w-full h-auto block pointer-events-none select-none" 
                      draggable={false}
                    />
                    <div className={`absolute -inset-2 border border-cyan-400/40 border-dashed opacity-0 group-hover/wm:opacity-100 ${isDragging ? 'opacity-100 border-cyan-400' : ''} transition-all pointer-events-none rounded`}>
                      <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-cyan-400 rounded-full"></div>
                    </div>
                  </div>
                )
              )}
            </div>
          )}
          
          <div className="absolute bottom-3 right-5 text-[10px] font-mono flex items-center gap-2 px-3 py-1 bg-black/60 rounded-full border border-cyan-900/30 backdrop-blur-md">
             <div className={`w-1.5 h-1.5 rounded-full ${isTiled ? 'bg-purple-500 shadow-[0_0_8px_#a855f7]' : 'bg-green-500 shadow-[0_0_8px_#22c55e]'}`}></div>
             <span className="text-gray-300">{isTiled ? '平铺模式: 激活' : '单图模式: 激活'}</span>
             {watermarkConfig.rotation !== 0 && <span className="text-cyan-500 ml-2">角度: {watermarkConfig.rotation}°</span>}
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-cyan-900/30 bg-black/80 backdrop-blur-sm py-4 mt-auto relative z-50">
        <div className="max-w-7xl mx-auto px-4 flex flex-col md:flex-row justify-between items-center text-[10px] text-cyan-800 font-mono">
          <div className="tracking-widest uppercase mb-2 md:mb-0">
            2025 @鬼灯满月 All rights reserved.
          </div>
          <div className="flex items-center gap-4">
            <span className="hover:text-cyan-400 transition-colors cursor-pointer">PRIVACY_PROTOCOL</span>
            <span className="text-cyan-900">|</span>
            <span className="hover:text-cyan-400 transition-colors cursor-pointer">SYSTEM_ONLINE</span>
          </div>
        </div>
      </footer>

    </div>
  );
}