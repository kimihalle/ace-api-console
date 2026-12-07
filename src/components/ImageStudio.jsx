import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Scan } from './icons.jsx';
import ModelSelect from './ModelSelect.jsx';
import ImageStudioHistoryDialog from './ImageStudioHistoryDialog.jsx';
import ImageStudioPreviewDialog from './ImageStudioPreviewDialog.jsx';
import { editImage, generateImage, newApi } from '../lib/newapi.js';
import { fullTokenKey } from '../lib/tokens.js';
import { imageModels, imageRequest, imageSizePresets, imageSources } from '../lib/image-studio.js';
import { ccSwitchModels } from '../lib/cc-switch.js';
import { downloadStudioImage } from '../lib/image-studio-download.js';
import { t } from '../lib/i18n.js';
import './ImageStudio.css';

function SizeIcon({ width, height }) {
  const scale = 18 / Math.max(width, height);
  const w = width * scale;
  const h = height * scale;
  return <svg className="image-studio-size-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x={(24 - w) / 2} y={(24 - h) / 2} width={w} height={h} rx="2" stroke="currentColor" strokeWidth="1.6" /></svg>;
}

const sizes = imageSizePresets.map((value) => {
  const [width, height] = value.split('x').map(Number);
  const divisor = (a, b) => b ? divisor(b, a % b) : a;
  const d = divisor(width, height);
  return { value, label: `${width / d}:${height / d}（${width} × ${height}）`, icon: <SizeIcon width={width} height={height} /> };
});

const maxReferenceBytes = 20 * 1024 * 1024;
const referenceTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);

export default function ImageStudio({ models = [], userId, onToast }) {
  const [tokens, setTokens] = useState([]);
  const [tokensLoading, setTokensLoading] = useState(true);
  const [tokenId, setTokenId] = useState('');
  const [model, setModel] = useState('');
  const [prompt, setPrompt] = useState('');
  const [reference, setReference] = useState(null);
  const [referenceReady, setReferenceReady] = useState(false);
  const [size, setSize] = useState('');
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [works, setWorks] = useState([]);
  const [activeWorkId, setActiveWorkId] = useState('');
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [historyCount, setHistoryCount] = useState(null);
  const [downloadingImage, setDownloadingImage] = useState('');
  const [downloadingAll, setDownloadingAll] = useState(false);
  const historyRequestId = useRef(0);
  const promptInput = useRef(null);
  const [preview, setPreview] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const refreshHistoryCount = useCallback(async () => {
    const requestId = ++historyRequestId.current;
    try {
      const records = await newApi.imageStudioRecords();
      if (requestId === historyRequestId.current) {
        setHistoryCount(records.reduce((total, record) => total + Math.max(0, Number(record.image_count) || 0), 0));
      }
    } catch {
      if (requestId === historyRequestId.current) setHistoryCount(null);
    }
  }, []);

  useEffect(() => {
    void refreshHistoryCount();
    return () => { historyRequestId.current += 1; };
  }, [refreshHistoryCount, userId]);

  useEffect(() => {
    if (reference) return () => URL.revokeObjectURL(reference.preview);
  }, [reference]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const first = await newApi.tokens('?p=1&size=100');
        const items = [...(first?.items || [])];
        const total = Number(first?.total || items.length);
        for (let page = 2; items.length < total && page <= 10; page += 1) {
          const next = await newApi.tokens(`?p=${page}&size=100`);
          const batch = next?.items || [];
          if (!batch.length) break;
          items.push(...batch);
        }
        if (active) setTokens(items.filter((item) => Number(item.status) === 1));
      } catch (cause) {
        if (active) setError(cause.message || '密钥加载失败');
      } finally {
        if (active) setTokensLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, []);

  const selectedToken = tokens.find((item) => String(item.id) === tokenId);
  const availableModels = useMemo(() => {
    const imageOptions = imageModels(models);
    if (!selectedToken) return imageOptions;
    const allowed = new Set(ccSwitchModels(imageOptions, selectedToken));
    return imageOptions.filter((item) => allowed.has(item.name));
  }, [models, selectedToken]);
  useEffect(() => {
    if (model && !availableModels.some((item) => item.name === model)) setModel('');
  }, [availableModels, model]);

  const submit = async (event) => {
    event.preventDefault();
    if (busy || (reference && !referenceReady)) return;
    setError('');
    if (!selectedToken) return setError('请先选择一个启用中的 API 密钥');
    let payload;
    try {
      payload = imageRequest({ model, prompt, size, count });
    } catch (cause) {
      return setError(cause.message);
    }
    const controller = new AbortController();
    setBusy(true);
    try {
      const key = await newApi.tokenKey(selectedToken.id);
      const secret = fullTokenKey(key?.key);
      if (!secret) throw new Error('无法读取密钥，请在 API 密钥页检查该密钥');
      const generated = reference
        ? await editImage(secret, payload, reference.file, controller.signal)
        : await generateImage(secret, payload, controller.signal);
      const sources = imageSources(generated.data);
      if (!sources.length) throw new Error('上游未返回可显示的图片');
      const record = { id: crypto.randomUUID(), request_id: generated.requestId, model, prompt: payload.prompt, sources };
      const displayRecord = { ...record, requestedSize: payload.size || '', createdAt: Date.now() };
      try {
        if (!record.request_id) throw new Error('服务端没有返回请求编号');
        await newApi.saveImageStudioRecord(record);
        setWorks((previous) => [displayRecord, ...previous].slice(0, 12));
        setActiveWorkId(record.id);
        setActiveImageIndex(0);
        void refreshHistoryCount();
      } catch (cause) {
        setWorks((previous) => [displayRecord, ...previous].slice(0, 12));
        setActiveWorkId(record.id);
        setActiveImageIndex(0);
        throw new Error(t('图片已生成，但记录保存失败：{reason}', { reason: cause.message || t('请稍后重试') }));
      }
    } catch (cause) {
      setError(cause.message || '生成失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  const chooseReference = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const extension = file.name.split('.').pop()?.toLowerCase();
    const extensionType = ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' })[extension];
    if (!referenceTypes.has(file.type || extensionType)) {
      setError(t('参考图片仅支持 PNG、JPG 或 WebP 格式'));
      event.target.value = '';
      return;
    }
    if (file.size > maxReferenceBytes) {
      setError(t('参考图片不能超过 20 MB'));
      event.target.value = '';
      return;
    }
    setError('');
    setReferenceReady(false);
    setReference({ file, preview: URL.createObjectURL(file) });
  };

  const removeReference = () => {
    setReference(null);
    setReferenceReady(false);
  };

  const activeWork = works.find((work) => work.id === activeWorkId) || works[0] || null;
  const recentImages = works.flatMap((work) => work.sources.map((source, index) => ({ work, source, index }))).slice(0, 8);

  const reuseWork = (work) => {
    setPrompt(work.prompt);
    if (availableModels.some((item) => item.name === work.model)) setModel(work.model);
    setSize(work.requestedSize || '');
    promptInput.current?.focus();
  };

  const downloadOne = async (work, index) => {
    const id = `${work.id}-${index}`;
    setDownloadingImage(id);
    try {
      await downloadStudioImage(work.sources[index], `image-${work.createdAt}-${index + 1}`);
    } catch {
      onToast?.(t('图片下载失败，请稍后重试'));
    } finally {
      setDownloadingImage('');
    }
  };

  const downloadAll = async (work) => {
    if (!work || downloadingAll) return;
    setDownloadingAll(true);
    try {
      await Promise.all(work.sources.map((source, index) => downloadStudioImage(source, `image-${work.createdAt}-${index + 1}`)));
    } catch {
      onToast?.(t('图片下载失败，请稍后重试'));
    } finally {
      setDownloadingAll(false);
    }
  };

  const formatSize = (value) => value ? value.replace('x', ' × ') : t('模型默认');

  return <div className="image-studio">
    <div className="image-studio-grid">
      <section className="image-studio-compose" aria-label={t('图片生成设置')}>
        <div className="image-studio-section-head"><h2>{t('创作设置')}</h2></div>
        <form onSubmit={submit}>
          <div className="image-studio-fields">
            <label className="image-studio-field"><span>{t('API 密钥')}</span><ModelSelect className="image-studio-select" value={tokenId} onChange={setTokenId} options={tokens.map((item) => ({ value: String(item.id), label: item.name || `Key ${item.id}`, description: item.group || '' }))} placeholder={tokensLoading ? t('正在加载密钥') : t('选择已有密钥')} ariaLabel={t('选择 API 密钥')} disabled={busy || tokensLoading} /></label>
            <label className="image-studio-field"><span>{t('图片模型')}</span><ModelSelect className="image-studio-select" value={model} onChange={setModel} options={availableModels.map((item) => ({ value: item.name, label: item.name, description: item.vendor }))} placeholder={t('选择生图模型')} ariaLabel={t('选择生图模型')} disabled={busy} /></label>
          </div>
          <label className="image-studio-field image-studio-prompt"><span>{t('画面描述')}</span><textarea ref={promptInput} value={prompt} onChange={(event) => setPrompt(event.target.value)} maxLength={4000} disabled={busy} required /><small>{prompt.length} / 4000</small></label>
          <div className="image-studio-reference">
            <div className="image-studio-reference-heading"><span>{t('参考图片')}</span><small>{t('可选')}</small></div>
            {reference ? <div className="image-studio-reference-file">
              <img src={reference.preview} alt={t('参考图片预览')} onLoad={() => setReferenceReady(true)} onError={() => { removeReference(); setError(t('参考图片无法读取，请重新选择')); }} />
              <span className="image-studio-reference-name" title={reference.file.name}>{reference.file.name}<small>{reference.file.size < 1024 * 1024 ? `${Math.ceil(reference.file.size / 1024)} KB` : `${(reference.file.size / (1024 * 1024)).toFixed(1)} MB`}</small></span>
              <button type="button" className="image-studio-reference-remove" onClick={removeReference} disabled={busy}>{t('移除')}</button>
            </div> : <label className="image-studio-reference-pick">
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseReference} disabled={busy} />
              <span>{t('选择图片')}</span><small>{t('支持 PNG、JPG、WebP，最大 20 MB')}</small>
            </label>}
          </div>
          <div className="image-studio-fields image-studio-options">
            <label className="image-studio-field"><span>{t('画面尺寸')}</span><ModelSelect className="image-studio-select" value={size} onChange={setSize} options={[{ value: '', label: t('模型默认'), icon: <Scan size={22} aria-hidden="true" /> }, ...sizes]} ariaLabel={t('画面尺寸')} disabled={busy} allowEmpty /></label>
            <label className="image-studio-field"><span>{t('生成张数')}</span><div className="image-studio-count" role="group" aria-label={t('生成张数')}>{[1, 2, 3, 4].map((value) => <button type="button" key={value} className={count === value ? 'active' : ''} aria-pressed={count === value} disabled={busy} onClick={() => setCount(value)}>{value}</button>)}</div></label>
          </div>
          {error && <div className="image-studio-error" role="alert">{error}</div>}
          {!tokensLoading && tokens.length === 0 && <div className="image-studio-error" role="status">{t('暂无启用中的 API 密钥，请先到 API 密钥页面创建。')}</div>}
          {!tokensLoading && tokens.length > 0 && availableModels.length === 0 && <div className="image-studio-error" role="status">{t('此密钥分组暂无支持图片生成的模型。')}</div>}
          <button className="image-studio-submit" type="submit" aria-busy={busy} disabled={busy || !tokens.length || !availableModels.length || (reference && !referenceReady)}>{busy ? t(reference ? '正在编辑图片…' : '正在生成图片…') : t(reference ? '开始编辑' : '开始生成')}</button>
        </form>
      </section>
      <section className="image-studio-results" aria-label={t('生成结果')}>
        <div className="image-studio-results-head">
          <h2>{t('生成结果')}</h2>
          <div className="image-studio-results-nav">
            {works.length > 0 && <button className="image-studio-clear-link" type="button" onClick={() => { setWorks([]); setActiveWorkId(''); setActiveImageIndex(0); setPreview(null); }}>{t('清空当前作品')}</button>}
            <button className="image-studio-history-link" type="button" onClick={() => setHistoryOpen(true)}>
              <span>{t('历史记录')}</span>
              {historyCount !== null && <span className="image-studio-history-count">({historyCount})</span>}
            </button>
          </div>
        </div>
        {activeWork ? <div className="image-studio-results-body">
          <div className="image-studio-latest-head">
            <div className="image-studio-latest-meta">
              <strong>{activeWork.model}</strong>
              <span aria-hidden="true">·</span>
              <span>{formatSize(activeWork.requestedSize)}</span>
              <span aria-hidden="true">·</span>
              <span>{activeWork.sources.length} {t('张')}</span>
            </div>
            <button className="image-studio-download-all" type="button" onClick={() => void downloadAll(activeWork)} disabled={downloadingAll}>
              {downloadingAll ? t('正在下载…') : t('全部下载')}
            </button>
          </div>
          <div className="image-studio-output-grid">
            {activeWork.sources.map((source, index) => {
              const previewRecord = { ...activeWork, createdAt: activeWork.createdAt };
              const selected = activeImageIndex === index;
              const key = `${activeWork.id}-${index}`;
              return <article className={`image-studio-output-card${selected ? ' is-current' : ''}`} key={key}>
                <button type="button" className="image-studio-output-image" onClick={() => { setActiveImageIndex(index); setPreview({ record: previewRecord, source, index }); }} aria-label={`${t('查看图片')} ${index + 1}`}>
                  <img src={source} alt={`${activeWork.model} ${index + 1}`} />
                </button>
                <div className="image-studio-output-foot">
                  <span>{formatSize(activeWork.requestedSize)}</span>
                  <div>
                    <button type="button" onClick={() => reuseWork(activeWork)}>{t('复用')}</button>
                    <button type="button" onClick={() => void downloadOne(activeWork, index)} disabled={downloadingAll || downloadingImage === key}>{downloadingImage === key ? t('下载中…') : t('下载')}</button>
                  </div>
                </div>
              </article>;
            })}
          </div>
          {recentImages.length > 0 && <div className="image-studio-recent">
            <h3>{t('最近生成')}</h3>
            <div className="image-studio-recent-strip" role="group" aria-label={t('最近生成')}>
              {recentImages.map(({ work, source, index }) => {
                const isSelected = activeWork.id === work.id && activeImageIndex === index;
                return <button type="button" key={`${work.id}-${index}`} className={`image-studio-recent-item${isSelected ? ' is-current' : ''}`} onClick={() => { setActiveWorkId(work.id); setActiveImageIndex(index); }} aria-pressed={isSelected} aria-label={`${work.model} · ${index + 1}`} title={`${work.model} · ${new Date(work.createdAt).toLocaleTimeString()}`}>
                  <img src={source} alt="" loading="lazy" />
                </button>;
              })}
            </div>
          </div>}
        </div> : <div className="image-studio-empty"><span><ImagePlus size={34} strokeWidth={1.5} /></span><strong>{t('还没有生成的图片')}</strong></div>}
      </section>
    </div>
    {preview && <ImageStudioPreviewDialog {...preview} onClose={() => setPreview(null)} onToast={onToast} />}
    {historyOpen && <ImageStudioHistoryDialog userId={userId} onClose={() => setHistoryOpen(false)} onToast={onToast} />}
  </div>;
}
