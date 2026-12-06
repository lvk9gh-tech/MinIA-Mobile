import { apiBase } from './src/lib/api';
import { VoiceControls, SpeakButton } from './VoiceControls';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as LegacyFS from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { fetch as expoFetch } from 'expo/fetch';
import * as Clipboard from 'expo-clipboard';
import SafeMarkdown from './SafeMarkdown';
import { supabase } from './src/lib/supabase';
import { AuthScreen } from './src/screens/AuthScreen';
import type { Session } from '@supabase/supabase-js';
import React, { useState, useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Linking, Image, View, Text, StyleSheet, Pressable, TextInput, ScrollView, KeyboardAvoidingView, Platform, Modal, Alert } from 'react-native';

type Message = { role: 'user' | 'assistant'; text: string; raw?: Record<string, unknown> }; 
type Chat = { id: string; title: string; messages: Message[]; snapshot: unknown[] };
const C = { bg: '#0D1117', panel: '#161B22', green: '#8CE9B2', text: '#E6EDF3', muted: '#9BA7B5', border: '#30363D' };
const shortcuts = [
  { icon: 'code-slash-outline', title: 'Programar', prompt: 'Me ajude a programar.' },
  { icon: 'globe-outline', title: 'Pesquisar', prompt: 'Quero pesquisar um assunto.' },
  { icon: 'image-outline', title: 'Analisar imagens', prompt: 'Quero criar uma imagem.' },
  { icon: 'document-text-outline', title: 'Analisar documentos', prompt: 'Quero analisar um documento.' },
] as const;

function Screen({ session }: { session: Session }) {
  const [chats, setChats] = useState<Chat[]>([]);
  const [active, setActive] = useState('');
  const [draft, setDraft] = useState('');
  const [searchMode,setSearchMode]=useState<'off'|'auto'|'manual'>('off');
  const [searching,setSearching]=useState(false);
  const [developer, setDeveloper] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [language, setLanguage] = useState('auto');
  const [task, setTask] = useState('create');
  const [level, setLevel] = useState('advanced');
  const languages = ['auto','Python','JavaScript','TypeScript','HTML/CSS','Java','C','C++','C#','Lua','Luau','SQL','PHP','Kotlin','Rust','Go','Swift'];
  const tasks = [['create','Criar código'],['fix','Corrigir bugs'],['explain','Explicar código'],['refactor','Refatorar e otimizar'],['security','Analisar segurança'],['project','Criar projeto']];
  const levels = [['fast','Rápido'],['advanced','Avançado'],['deep','Profundo']];

  const [attachments, setAttachments] = useState<{uri:string;base64:string;name?:string}[]>([]);
  const [picking, setPicking] = useState(false);
  const pickLock = React.useRef(false);
  useEffect(()=>{setAttachments([]);},[active]);
  async function pickImage(camera:boolean) {
    if (voiceBusy || pickLock.current || inFlight.current || attachments.length >= 3) return;
    pickLock.current=true; setPicking(true);
    try {
      if(camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {Alert.alert('Permissão','Autorize a câmera nas configurações.');return;}
      const options: ImagePicker.ImagePickerOptions = {mediaTypes:['images'],quality:1,exif:false};
      const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync({...options,allowsMultipleSelection:true,selectionLimit:3-attachments.length});
      if(result.canceled) return;
      const next: {uri:string;base64:string;name?:string}[]=[];
      for(const asset of result.assets.slice(0,3-attachments.length)) {
        if((asset.fileSize ?? 0)>5*1024*1024) throw new Error('Imagem acima de 5 MB.');
        const scale=Math.min(1,1280/Math.max(asset.width,asset.height));
        const image=await ImageManipulator.manipulateAsync(asset.uri,scale<1?[{resize:{width:Math.max(1,Math.round(asset.width*scale)),height:Math.max(1,Math.round(asset.height*scale))}}]:[],{compress:0.75,format:ImageManipulator.SaveFormat.JPEG,base64:true});
        if(!image.base64 || image.base64.length>6990508) throw new Error('Imagem inválida ou muito grande.');
        next.push({uri:image.uri,base64:image.base64});
      }
      setAttachments(old=>[...old,...next].slice(0,3));
    } catch(e) {Alert.alert('Imagem',e instanceof Error?e.message:'Não foi possível abrir a imagem.');}
    finally {pickLock.current=false;setPicking(false);}
  }
  async function pickDocument() {
    if (voiceBusy || pickLock.current || inFlight.current || attachments.length >= 3) return;
    pickLock.current=true; setPicking(true);
    const limit = 10 * 1024 * 1024;
    const cache = LegacyFS.cacheDirectory;
    const temporary = new Set<string>();
    const isPickerCache = (uri:string) => !!cache && uri.startsWith(cache + 'DocumentPicker/') && !uri.includes('..') && !uri.includes('%');
    try {
      const result=await DocumentPicker.getDocumentAsync({type:'*/*',multiple:true,copyToCacheDirectory:true});
      if(result.canceled) return;
      for (const asset of result.assets) if (isPickerCache(asset.uri)) temporary.add(asset.uri);
      const next: typeof attachments=[];
      for(const asset of result.assets.slice(0,3-attachments.length)) {
        if(!/\.(pdf|docx|xlsx|pptx|csv|txt)$/i.test(asset.name)) throw new Error('Formato não suportado.');
        if(typeof asset.size === 'number' && (asset.size <= 0 || asset.size > limit)) throw new Error('Documento vazio ou acima de 10 MB.');
        const candidates = [asset.uri];
        if(cache) {
          const target = cache + 'minia-doc-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.tmp';
          temporary.add(target);
          try { await LegacyFS.copyAsync({from:asset.uri,to:target}); candidates.unshift(target); }
          catch { try { new File(asset.uri).copy(new File(target)); candidates.unshift(target); } catch {} }
        }
        let base64 = '';
        const failures:string[] = [];
        for(const uri of candidates) {
          let size:number|undefined;
          try { const info=await LegacyFS.getInfoAsync(uri); if(info.exists && !info.isDirectory) size=info.size; } catch {}
          if(!size) { try { size=new File(uri).size || undefined; } catch {} }
          size=size ?? asset.size;
          if(typeof size !== 'number' || !Number.isFinite(size) || size <= 0 || size > limit) { failures.push('tamanho'); continue; }
          const readers = [
            ['File.base64', () => new File(uri).base64()],
            ['LegacyFS', () => LegacyFS.readAsStringAsync(uri,{encoding:LegacyFS.EncodingType.Base64})],
            ['File.bytes', async () => {
              const data=await new File(uri).bytes();
              if(data.length !== size || data.length > limit) throw new Error('Tamanho inválido');
              const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
              const chunks:string[]=[]; let chunk='';
              for(let i=0;i<data.length;i+=3){
                const a=data[i], b=data[i+1] ?? 0, c=data[i+2] ?? 0;
                chunk+=alphabet[a>>2]+alphabet[((a&3)<<4)|(b>>4)]+(i+1<data.length?alphabet[((b&15)<<2)|(c>>6)]:'=')+(i+2<data.length?alphabet[c&63]:'=');
                if(chunk.length>=16384){chunks.push(chunk);chunk='';}
              }
              return chunks.join('')+chunk;
            }],
          ] as const;
          for(const [method,read] of readers){
            try {
              const value=await read();
              const bytes=Math.floor(value.length*3/4)-(value.endsWith('==')?2:value.endsWith('=')?1:0);
              if(!value || bytes!==size || bytes>limit || (typeof asset.size==='number' && bytes!==asset.size)) throw new Error('Documento incompleto');
              base64=value; break;
            } catch { failures.push(method); }
          }
          if(base64) break;
        }
        if(!base64) throw new Error('Não foi possível ler o documento ('+Array.from(new Set(failures)).join(', ')+'). Verifique se o arquivo está disponível offline e tem até 10 MB.');
        next.push({uri:asset.uri,base64,name:asset.name.slice(-200)});
      }
      setAttachments(old=>[...old,...next].slice(0,3));
    } catch(e) {Alert.alert('Documento',e instanceof Error?e.message:'Não foi possível abrir o documento.');}
    finally {
      for(const uri of temporary) { try { await LegacyFS.deleteAsync(uri,{idempotent:true}); } catch {} }
      pickLock.current=false;setPicking(false);
    }
  }
  function attach() {Alert.alert('Anexar arquivo','Escolha a origem',[{text:'Câmera',onPress:()=>void pickImage(true)},{text:'Galeria',onPress:()=>void pickImage(false)},{text:'Documentos',onPress:()=>void pickDocument()}]);}

  const [menu, setMenu] = useState(false);
  const [privacyOpen,setPrivacyOpen]=useState(false);
  const [privacy,setPrivacy]=useState<Record<string,boolean>>({});
  const [privacyBusy,setPrivacyBusy]=useState(false);
  const fields=['autorizar_documentos','autorizar_imagens','autorizar_audio','autorizar_pesquisa'];
  async function readPrivacy() {
    const {data,error}=await supabase!.from('preferencias').select(fields.join(',')).eq('usuario',session.user.id).maybeSingle();
    if(error) throw error;
    const row=data as unknown as Record<string,unknown>|null;
    return Object.fromEntries(fields.map(k=>[k,row?.[k]===true]));
  }
  async function openPrivacy(){setMenu(false);setPrivacyOpen(true);setPrivacyBusy(true);setPrivacy({});try{setPrivacy(await readPrivacy());}catch{Alert.alert('Privacidade','Não foi possível consultar as permissões.');}finally{setPrivacyBusy(false);}}
  async function changePrivacy(k:string,value:boolean){setPrivacyBusy(true);try{const {error}=await supabase!.from('preferencias').upsert({usuario:session.user.id,[k]:value},{onConflict:'usuario'});if(error)throw error;setPrivacy(await readPrivacy());}catch{setPrivacy({});Alert.alert('Privacidade','Não foi possível confirmar a alteração.');}finally{setPrivacyBusy(false);}}
  function confirmShare():Promise<boolean>{return new Promise(resolve=>Alert.alert('Compartilhar anexos?','Imagens e trechos de documentos serão enviados à Groq. Respostas podem conter dados dos arquivos e ficar no histórico.',[{text:'Cancelar',style:'cancel',onPress:()=>resolve(false)},{text:'Autorizar este envio',onPress:()=>resolve(true)}],{cancelable:true,onDismiss:()=>resolve(false)}));}

  const [busy, setBusy] = useState(false);
  const [model, setModel] = useState<'openai/gpt-oss-20b' | 'openai/gpt-oss-120b'>('openai/gpt-oss-20b');
  const inFlight = React.useRef(false);
  const request = React.useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
 const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const messages = chats.find(c => c.id === active)?.messages ?? [];
  const [ready, setReady] = useState(false);
  const [memOpen, setMemOpen] = useState(false);
  const [memories, setMemories] = useState<{id:string;conteudo:string}[]>([]);
  const [memoryDraft, setMemoryDraft] = useState('');
  const [rename, setRename] = useState<Chat | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const lock = React.useRef(false);
  const uid = session.user.id;
  async function refresh() {
    if (inFlight.current || lock.current) return;
    lock.current = true; setReady(false);
    try {
      const {data,error} = await supabase!.from('conversas').select('id,titulo,mensagens').eq('user_id',uid).order('criado_em',{ascending:false});
      if(error) throw error;
      const rows: Chat[] = (data ?? []).map(r => ({id:r.id,title:r.titulo,snapshot:r.mensagens ?? [],messages:(r.mensagens ?? []).map((m: any) => ({role:m.role,text:typeof m.content === 'string' ? m.content : '',raw:m}))}));
      setChats(rows); setActive(old => rows.some(r=>r.id===old) ? old : rows[0]?.id ?? '');
      setReady(true);
    } catch { Alert.alert('Histórico','Não foi possível carregar. Use Atualizar histórico.'); }
    finally {lock.current=false;}
  }
  useEffect(() => { void refresh(); }, [uid]);
  async function createChat() {
    const {data,error} = await supabase!.from('conversas').insert({user_id:uid}).select('id,titulo,mensagens').single();
    if(error) throw error;
    const chat: Chat = {id:data.id,title:data.titulo,messages:[],snapshot:[]};
    setChats(old=>[chat,...old]); setActive(chat.id); return chat;
  }
  async function newChat() {
    if (voiceBusy || !ready || inFlight.current || lock.current || pickLock.current) return;
    lock.current=true; setReady(false);
    try {await createChat(); setDraft(''); setMenu(false);} catch {Alert.alert('Não foi possível criar conversa');}
    finally {lock.current=false;setReady(true);}
  }
  async function save(chat:Chat, history:Message[]) {
    const payload=history.map(m=>m.raw ?? {role:m.role,content:m.text});
    const title=chat.snapshot.length ? chat.title : (history[0]?.text.slice(0,60) || chat.title);
    const {data,error}=await supabase!.from('conversas').update({mensagens:payload,...(!chat.snapshot.length ? {titulo:title}: {})}).eq('id',chat.id).eq('user_id',uid).eq('mensagens',JSON.stringify(chat.snapshot)).select('id,titulo');
    if(error || !data?.length) throw new Error('Não foi possível salvar. A conversa pode ter mudado na web. Copie a resposta antes de atualizar.');
    setChats(old=>old.map(c=>c.id===chat.id?{...c,title:data[0].titulo,snapshot:payload,messages:history}:c));
  }
  async function loadMemories() {
    const {data,error}=await supabase!.from('memorias').select('id,conteudo').eq('user_id',uid).order('criado_em',{ascending:false});
    if(error) {Alert.alert('Não foi possível carregar memórias');return;}
    setMemories(data ?? []);setMenu(false);setMemOpen(true);
  }
  async function changeMemory(id?:string) {
    if(lock.current) return; lock.current=true;
    try {const result=id ? await supabase!.from('memorias').delete().eq('id',id).eq('user_id',uid) : await supabase!.from('memorias').insert({user_id:uid,conteudo:memoryDraft.trim().slice(0,1000)});
      if(result.error) throw result.error;setMemoryDraft('');await loadMemories();
    } catch {Alert.alert('Não foi possível alterar memória');} finally {lock.current=false;}
  }
  async function editChat(chat:Chat, remove=false) {
    if(inFlight.current || lock.current) return;lock.current=true;
    try {const q=supabase!.from('conversas'); const result=await (remove?q.delete():q.update({titulo:titleDraft.trim().slice(0,100)})).eq('id',chat.id).eq('user_id',uid).select('id');
      if(result.error || !result.data?.length) throw new Error();setRename(null);
    } catch {Alert.alert('Não foi possível alterar conversa');} finally {lock.current=false;await refresh();}
  }
  async function send(retryIndex?: number) {
    const retry = typeof retryIndex === 'number';
    const text = draft.trim() || (attachments.length ? "Analise os anexos." : "");
    if (voiceBusy || (!retry && !text) || inFlight.current || !ready || lock.current || pickLock.current) return;
    const base = apiBase();
    if (!base) { Alert.alert('Configuração', 'Configure uma URL HTTPS da API (HTTP apenas em desenvolvimento).'); return; }
    if (text.length > 12000 && !retry) { Alert.alert('Mensagem muito longa'); return; }
    let chat = chats.find(c=>c.id===active);
    let id = active;
    const images = retry ? [] : attachments.filter(a=>!a.name).map(a=>a.base64);
    const documents = retry ? [] : attachments.filter(a=>a.name).map(a=>({name:a.name!,base64:a.base64}));
    const dev = retry ? messages[retryIndex! - 1]?.raw?.developer : developer ? {language,task,level} : undefined;
    const storedText = text + (images.length ? '\n[Imagens anexadas: '+images.length+'; arquivos não salvos]' : '') + (documents.length ? '\n[Documentos anexados: '+documents.map(d=>d.name).join(', ')+'; arquivos não salvos]' : '');
    const history: Message[] = retry ? messages.slice(0, retryIndex) : [...messages, { role: 'user', text:storedText, raw:{role:'user',content:storedText,...(dev ? {developer:dev} : {})} }];
    if(retry && /\[(Imagens|Documentos) anexad[ao]s:/.test(history[history.length-1]?.text ?? '')) {Alert.alert('Anexo não armazenado','Envie o arquivo novamente em uma nova mensagem.');return;}
    if (history[history.length - 1]?.role !== 'user') return;
    inFlight.current = true; setBusy(true);
    if(images.length || documents.length){
      try{const p=await readPrivacy();if((images.length&&!p.autorizar_imagens)||(documents.length&&!p.autorizar_documentos)){Alert.alert('Compartilhamento bloqueado','Autorize em Privacidade e dados.');inFlight.current=false;setBusy(false);return;}if(!await confirmShare()){inFlight.current=false;setBusy(false);return;}}
      catch{Alert.alert('Privacidade','Não foi possível verificar a autorização.');inFlight.current=false;setBusy(false);return;}
    }
    let query: string | undefined;
    const candidate = (retry ? history[history.length-1].text : text).slice(0,400);
    const normalized = candidate.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    if (searchMode==='manual' || (searchMode==='auto' && /\b(hoje|agora|atualmente|noticias|pesquise|pesquisar|cotacao|mais recente|atualizado|documentacao oficial|tempo real)\b/.test(normalized))) {
      try {
        if (!(await readPrivacy()).autorizar_pesquisa) {Alert.alert('Pesquisa bloqueada','Autorize em Privacidade e dados.');inFlight.current=false;setBusy(false);return;}
        const approved=await new Promise<boolean>(resolve=>Alert.alert('Enviar consulta ao buscador?',candidate,[{text:'Cancelar',style:'cancel',onPress:()=>resolve(false)},{text:'Pesquisar',onPress:()=>resolve(true)}],{cancelable:true,onDismiss:()=>resolve(false)}));
        if(!approved){inFlight.current=false;setBusy(false);return;}
        query=candidate;setSearching(true);
      } catch {Alert.alert('Pesquisa','Não foi possível verificar a autorização.');inFlight.current=false;setBusy(false);return;}
    }
    if (!retry) setDraft('');
    const controller = new AbortController(); request.current = controller;
    let sources: {titulo:string;url:string}[] = []; let notice = '';
    let answer = ''; let stopped = false; let lastPaint=0;
    const timer = setTimeout(() => { stopped = true; controller.abort(); }, 120000);
    const update = () => setChats(old => old.map(c => c.id === id ? { ...c, messages: [...history, { role: 'assistant', text: answer, raw:{role:'assistant',content:answer,sources,notice} }] } : c));
    try {
      if (!chat) { chat=await createChat(); id=chat.id; }
      update();
      const { data } = await supabase!.auth.getSession();
      if (!data.session) throw new Error('Entre novamente na sua conta.');
      const response = await expoFetch(base.replace(/\/$/, '') + '/chat/stream', {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token },
        body: JSON.stringify({ model, developer: dev, search_query: query, images, documents, messages: history.filter(m => m.text.trim()).slice(-20).reduceRight<{role:Message['role'];content:string}[]>((acc,m)=>{const content=m.text.slice(0,12000);return acc.reduce((n,x)=>n+x.content.length,0)+content.length<=48000?[{role:m.role,content},...acc]:acc;},[]) }),
      });
      if (!response.ok) { const result = await response.json(); throw new Error(typeof result.detail === 'string' ? result.detail : 'Falha na solicitação.'); }
      if (!response.body) throw new Error('Streaming indisponível.');
      const reader = response.body.getReader();
      const decoder = new TextDecoder(); let buffer = ''; let complete = false;
      try {
        while (true) {
          const {value, done} = await reader.read();
          buffer += done ? decoder.decode() : decoder.decode(value, {stream:true});
          const lines = buffer.split('\n'); buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.trim()) continue;
            const event = JSON.parse(line);
            if (event.search) { sources=Array.isArray(event.search.sources)?event.search.sources:[]; notice=typeof event.search.notice==='string'?event.search.notice:'';setSearching(false);update(); }
            if (event.error) throw new Error(event.error);
            if (typeof event.delta === 'string') { answer += event.delta; if(answer.length>60000)throw new Error('Resposta acima do limite.'); const now=Date.now(); if(now-lastPaint>=80){lastPaint=now;update();} }
            if (event.done) complete = true;
          }
          if (done || complete) break;
        }
      } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
      update();
      if (!complete || !answer.trim()) throw new Error('Resposta incompleta.');
      await save(chat, [...history,{role:'assistant',text:answer,raw:{role:'assistant',content:answer,sources,notice}}]);
      if(!retry) setAttachments([]);
    } catch (error) {
      if (answer) update();
      if (!answer) setChats(old => old.map(c => c.id === id ? { ...c, messages: history } : c));
      if (!controller.signal.aborted || stopped) Alert.alert('Falha na resposta', stopped ? 'Tempo limite atingido.' : error instanceof Error ? error.message : 'Verifique a conexão.');
    } finally { clearTimeout(timer); request.current = null; inFlight.current = false; setBusy(false);setSearching(false); }
  }
  const copy = React.useCallback(async (text: string) => { try { await Clipboard.setStringAsync(text); Alert.alert('Copiado'); } catch { Alert.alert('Não foi possível copiar'); } }, []);

  const [voiceBusy, setVoiceBusy] = useState(false);
  return (
    <SafeAreaView style={s.safe}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={s.header}>
          <Pressable accessibilityLabel="Abrir menu" onPress={() => setMenu(true)} style={s.icon}><Ionicons name="menu-outline" size={27} color={C.text} /></Pressable>
          <Pressable onPress={() => Alert.alert("Modelo", "Escolha o modelo", [{text:"20B — Rápido",onPress:()=>setModel("openai/gpt-oss-20b")},{text:"120B — Avançado",onPress:()=>setModel("openai/gpt-oss-120b")},{text:"Cancelar",style:"cancel"}])}><Text style={s.brand}>Min<Text style={s.green}>.Ia</Text></Text><Text style={s.footer}>{model.includes("120b") ? "120B" : "20B"} ▾</Text></Pressable>
          <Pressable accessibilityLabel="Nova conversa" onPress={newChat} style={s.icon}><Ionicons name="create-outline" size={25} color={C.text} /></Pressable>
        </View>
        <ScrollView style={s.flex} ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content, !messages.length && s.empty]} onContentSizeChange={() => { if (messages.length) scroll.current?.scrollToEnd({ animated: !busy }); }}>
          {!messages.length ? <>
            <View style={s.hero}><View style={s.symbol}><Image source={require("./assets/minia-symbol.png")} style={{width:60,height:60}} resizeMode="contain" accessibilityLabel="Símbolo Min.Ia" /></View><Text style={s.version}>MIN.IA MOBILE · 0.9.5</Text><Text style={s.title}>O que vamos criar hoje?</Text><Text style={s.subtitle}>Inteligência sem complicações.</Text></View>
            <View style={s.shortcuts}>{shortcuts.map(item => <Pressable key={item.title} style={s.tile} onPress={() => item.icon === "code-slash-outline" ? setDevOpen(true) : item.icon === "image-outline" ? attach() : item.icon === "document-text-outline" ? void pickDocument() : setSearchMode('manual')}><Ionicons name={item.icon} size={23} color={C.green} /><Text style={s.tileText}>{item.title}</Text><Ionicons name="chevron-forward" size={17} color={C.muted} /></Pressable>)}</View>
          </> : messages.map((m, i) => <View key={i} style={[s.bubble, m.role === 'user' ? s.userBubble : s.assistantBubble]}><View style={{flexDirection:"row",alignItems:"center",gap:6,marginBottom:6}}>{m.role === "assistant" && <Image source={require("./assets/minia-symbol.png")} style={{width:18,height:18}} resizeMode="contain"/>}<Text style={[s.messageLabel,{marginBottom:0}]}>{m.role === "user" ? "Você" : "Min.Ia"}</Text></View>{m.role === 'assistant' ? <><SafeMarkdown text={m.text || 'Gerando resposta…'} onCopy={copy} allowSave={!busy} />{typeof m.raw?.notice==='string' && !!m.raw.notice && <Text style={{color:C.muted}}>{m.raw.notice}</Text>}{Array.isArray(m.raw?.sources) && m.raw.sources.map((source: {titulo:string;url:string},n:number)=>typeof source.url==='string' && /^https?:\/\//i.test(source.url) ? <Pressable key={n} onPress={()=>Alert.alert('Abrir fonte externa?',source.url,[{text:'Cancelar',style:'cancel'},{text:'Abrir',onPress:()=>void Linking.openURL(source.url).catch(()=>Alert.alert('Não foi possível abrir a fonte'))}])}><Text style={{color:C.green,paddingTop:8}}>{n+1}. {source.titulo}</Text></Pressable>:null)}{!!m.text && <Pressable onPress={() => copy(m.text)}><Text style={{color:C.green,paddingTop:8}}>Copiar resposta</Text></Pressable>}{!!m.text && !busy && <SpeakButton text={m.text} />}</> : <Text selectable style={s.message}>{m.text}</Text>}{!busy && i === messages.length-1 && <Pressable onPress={() => send(m.role === 'assistant' ? i : i+1)}><Text style={{color:C.green,paddingTop:8}}> {m.role === 'assistant' ? 'Regenerar' : 'Tentar novamente'}</Text></Pressable>}</View>)}
        </ScrollView>
        <View style={s.bottom}>{searching && <Text style={{color:C.green}}>Pesquisando na internet…</Text>}<Pressable disabled={busy||picking||voiceBusy} onPress={()=>Alert.alert('Pesquisa na internet','Escolha o modo. Cada consulta exige confirmação.',[{text:'Desativada',onPress:()=>setSearchMode('off')},{text:'Automática',onPress:()=>setSearchMode('auto')},{text:'Manual',onPress:()=>setSearchMode('manual')}])}><Text style={{color:searchMode==='off'?C.muted:C.green,paddingVertical:8}}>Pesquisa: {searchMode==='off'?'Desativada':searchMode==='auto'?'Automática':'Manual'} ▾</Text></Pressable><Pressable disabled={busy||picking||voiceBusy} onPress={()=>setDevOpen(true)} style={{paddingVertical:8}}><Text style={{color:developer?C.green:C.muted}}> {developer ? 'Developer · '+language+' · '+(levels.find(x=>x[0]===level)?.[1] ?? level) : 'Modo programador ▾'}</Text></Pressable>{attachments.length>0 && <ScrollView horizontal style={{maxHeight:90}}>{attachments.map((a,i)=><View key={i} style={{margin:4}}>{a.name ? <View style={{width:100,height:72,padding:5,backgroundColor:C.panel,borderRadius:10}}><Ionicons name="document-text-outline" size={24} color={C.green}/><Text numberOfLines={2} style={{color:C.text,fontSize:11}}>{a.name}</Text></View> : <Image source={{uri:a.uri}} style={{width:72,height:72,borderRadius:10}}/>}<Pressable disabled={busy||picking} accessibilityLabel="Remover anexo" onPress={()=>setAttachments(old=>old.filter((_,j)=>j!==i))} style={{position:'absolute',right:0,top:0,backgroundColor:C.bg,borderRadius:12}}><Ionicons name="close-circle" size={24} color={C.text}/></Pressable></View>)}</ScrollView>}<View style={s.composer}>
          <Pressable accessibilityLabel="Anexar arquivo" disabled={busy||picking||!ready||voiceBusy} style={s.icon} onPress={attach}><Ionicons name="add-circle-outline" size={25} color={C.muted} /></Pressable>
          <TextInput style={s.input} multiline placeholder="Pergunte à Min.Ia" placeholderTextColor={C.muted} value={draft} onChangeText={setDraft} />
          <VoiceControls disabled={busy || picking || !ready} onBusy={setVoiceBusy} onText={text=>setDraft(old=>[old.trim(),text].filter(Boolean).join(" ").slice(0,12000))} authorize={async()=>{const p=await readPrivacy();return p.autorizar_audio===true;}} getToken={async()=>{const {data}=await supabase!.auth.getSession();return data.session?.access_token;}} />
          <Pressable accessibilityLabel={busy ? "Interromper resposta" : "Enviar mensagem"} disabled={voiceBusy || (!busy && ((!draft.trim() && !attachments.length) || !ready || picking))} onPress={() => busy ? request.current?.abort() : send()} style={[s.send, (!busy && !draft.trim() && !attachments.length) && { opacity: 0.4 }]}><Ionicons name={busy ? "stop" : "arrow-up"} size={23} color={C.bg} /></Pressable>
        </View><Text style={s.footer}>{busy ? "Min.Ia está pensando…" : "Versão de desenvolvimento · IA conectada"}</Text></View>
      </KeyboardAvoidingView>
      <Modal visible={devOpen} onRequestClose={()=>setDevOpen(false)} animationType="slide"><SafeAreaView style={[s.safe,{padding:16}]}><Text style={s.brand}>Developer Intelligence</Text><ScrollView contentContainerStyle={{gap:10,paddingVertical:12}}><Text style={s.subtitle}>Linguagem</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{languages.map(v=><Pressable key={v} style={[s.tile,language===v&&{borderColor:C.green}]} onPress={()=>setLanguage(v)}><Text style={s.message}>{v==='auto'?'Automática':v}</Text></Pressable>)}</View><Text style={s.subtitle}>Ferramenta</Text>{tasks.map(([v,label])=><Pressable key={v} style={[s.tile,task===v&&{borderColor:C.green}]} onPress={()=>setTask(v)}><Text style={s.tileText}>{label}</Text></Pressable>)}<Text style={s.subtitle}>Nível de análise</Text>{levels.map(([v,label])=><Pressable key={v} style={[s.tile,level===v&&{borderColor:C.green}]} onPress={()=>setLevel(v)}><Text style={s.tileText}>{label}</Text></Pressable>)}<Text style={s.subtitle}>Código enviado como mensagem é processado pela IA e pode ficar no histórico. Não envie segredos.</Text></ScrollView><Pressable style={s.tile} onPress={()=>{setDeveloper(true);setDevOpen(false);}}><Text style={[s.tileText,s.green]}>Ativar modo programador</Text></Pressable><Pressable style={s.tile} onPress={()=>{setDeveloper(false);setDevOpen(false);}}><Text style={s.tileText}>Voltar ao modo normal</Text></Pressable></SafeAreaView></Modal>
      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <View style={s.overlay}><SafeAreaView style={s.drawer}><View style={s.drawerHeader}><View style={{flexDirection:"row",alignItems:"center",gap:8}}><Image source={require("./assets/minia-symbol.png")} style={{width:30,height:30}} resizeMode="contain"/><Text style={s.brand}>Min.Ia</Text></View><Pressable accessibilityLabel="Fechar menu" style={s.icon} onPress={() => setMenu(false)}><Ionicons name="close" size={26} color={C.text} /></Pressable></View><Pressable style={s.tile} onPress={newChat}><Ionicons name="add" size={23} color={C.green} /><Text style={s.tileText}>Nova conversa</Text></Pressable><Pressable style={s.tile} onPress={refresh}><Text style={s.tileText}>Atualizar histórico</Text></Pressable><Pressable style={s.tile} onPress={loadMemories}><Text style={s.tileText}>Memórias</Text></Pressable><Text style={s.historyTitle}>HISTÓRICO SALVO · segure para editar</Text><ScrollView>{chats.map(c => <Pressable key={c.id} style={[s.history, c.id === active && { backgroundColor: C.border }]} onLongPress={() => { if(!busy) {setMenu(false);setTitleDraft(c.title);setRename(c);} }} onPress={() => { if(busy || !ready || picking || voiceBusy) return; setActive(c.id); setDraft(''); setAttachments([]); setMenu(false); }}><Text numberOfLines={1} style={s.message}>{c.title}</Text></Pressable>)}</ScrollView><Pressable style={s.tile} onPress={()=>void openPrivacy()}><Ionicons name="shield-checkmark-outline" size={23} color={C.green}/><Text style={s.tileText}>Privacidade e dados</Text></Pressable><Text style={s.footer}>{session.user.email}</Text><Pressable style={s.tile} onPress={async () => { const { error } = await supabase!.auth.signOut({ scope: 'local' }); if (error) Alert.alert('Não foi possível sair', 'Tente novamente.'); }}><Ionicons name="log-out-outline" size={23} color={C.green}/><Text style={s.tileText}>Sair da conta</Text></Pressable><Text style={s.footer}>Min.Ia Mobile 0.9.5</Text></SafeAreaView><Pressable accessibilityLabel="Fechar menu" style={s.flex} onPress={() => setMenu(false)} /></View>
      </Modal>
      <Modal visible={privacyOpen} onRequestClose={()=>setPrivacyOpen(false)} animationType="slide"><SafeAreaView style={[s.safe,{padding:16}]}><Text style={s.brand}>Privacidade e dados</Text><Text style={s.subtitle}>Autorizações por conta. Revogar bloqueia novos envios, não apaga dados já enviados.</Text>{fields.map((k,i)=><Pressable key={k} disabled={privacyBusy || privacy[k]===undefined} style={s.tile} onPress={()=>void changePrivacy(k,!privacy[k])}><Text style={s.tileText}>{['Documentos e código — Groq','Imagens — Groq','Áudio — Groq','Pesquisa externa (futuro no mobile)'][i]}</Text><Text style={s.message}>{privacy[k]===undefined?'Indisponível':privacy[k]?'Revogar':'Autorizar'}</Text></Pressable>)}<Pressable style={s.tile} onPress={()=>setPrivacyOpen(false)}><Text style={s.tileText}>Fechar</Text></Pressable></SafeAreaView></Modal>
      <Modal visible={memOpen} onRequestClose={()=>setMemOpen(false)} animationType="slide"><SafeAreaView style={[s.safe,{padding:16}]}><Text style={s.brand}>Memórias</Text><Text style={s.subtitle}>Memórias compartilhadas com a versão web e enviadas à IA quando você conversa.</Text><TextInput style={s.input} value={memoryDraft} onChangeText={setMemoryDraft} maxLength={1000} placeholder="Nova memória" placeholderTextColor={C.muted}/><Pressable style={s.tile} disabled={!memoryDraft.trim()} onPress={()=>changeMemory()}><Text style={s.tileText}>Salvar memória</Text></Pressable><ScrollView>{memories.map(m=><View key={m.id} style={s.tile}><Text style={s.tileText}>{m.conteudo}</Text><Pressable onPress={()=>Alert.alert('Excluir memória?','Também será excluída na web.',[{text:'Cancelar'},{text:'Excluir',style:'destructive',onPress:()=>changeMemory(m.id)}])}><Ionicons name="trash-outline" size={24} color={C.green}/></Pressable></View>)}</ScrollView><Pressable style={s.tile} onPress={()=>setMemOpen(false)}><Text style={s.tileText}>Voltar</Text></Pressable></SafeAreaView></Modal>
      <Modal visible={!!rename} onRequestClose={()=>setRename(null)} animationType="slide"><SafeAreaView style={[s.safe,{padding:16}]}><Text style={s.brand}>Editar conversa</Text><TextInput style={s.input} value={titleDraft} onChangeText={setTitleDraft} maxLength={100}/><Pressable style={s.tile} disabled={!titleDraft.trim()} onPress={()=>rename && editChat(rename)}><Text style={s.tileText}>Renomear</Text></Pressable><Pressable style={s.tile} onPress={()=>rename && Alert.alert('Excluir conversa?','Também será excluída na web.',[{text:'Cancelar'},{text:'Excluir',style:'destructive',onPress:()=>editChat(rename,true)}])}><Text style={s.tileText}>Excluir</Text></Pressable><Pressable style={s.tile} onPress={()=>setRename(null)}><Text style={s.tileText}>Cancelar</Text></Pressable></SafeAreaView></Modal>
    </SafeAreaView>
  );
}
function Root() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    const { data } = supabase.auth.onAuthStateChange((_event, next) => { setSession(next); setLoading(false); });
    return () => data.subscription.unsubscribe();
  }, []);
  if (loading) return <SafeAreaView style={[s.safe, {justifyContent:'center'}]}><Image source={require("./assets/minia-logo.png")} style={{width:200,height:176,alignSelf:"center"}} resizeMode="contain"/><Text style={s.subtitle}>Carregando Min.Ia…</Text></SafeAreaView>;
  return session ? <Screen key={session.user.id} session={session}/> : <AuthScreen/>;
}
export default function App() { return <SafeAreaProvider><Root /></SafeAreaProvider>; }
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg }, flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.border },
  icon: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, brand: { color: C.text, fontSize: 23, fontWeight: '700' }, green: { color: C.green },
  content: { padding: 18, gap: 12 }, empty: { flexGrow: 1, justifyContent: 'center' }, hero: { alignItems: 'center', marginBottom: 16, gap: 10 },
  symbol: { width: 78, height: 78, borderRadius: 24, borderWidth: 1, borderColor: C.green, backgroundColor: C.panel, alignItems: 'center', justifyContent: 'center' },
  version: { color: C.muted, fontSize: 10, letterSpacing: 2 }, title: { color: C.text, fontSize: 26, fontWeight: '700', textAlign: 'center' }, subtitle: { color: C.muted, fontSize: 14, textAlign: 'center' },
  shortcuts: { gap: 9, width: '100%', maxWidth: 480, alignSelf: 'center' }, tile: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 52, borderRadius: 14, backgroundColor: C.panel, borderWidth: 1, borderColor: C.border }, tileText: { flex: 1, color: C.text, fontSize: 15 },
  bottom: { flexShrink: 0, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 }, composer: { flexDirection: 'row', alignItems: 'flex-end', borderRadius: 24, backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, padding: 5 }, input: { flex: 1, color: C.text, fontSize: 16, minHeight: 44, maxHeight: 120, paddingVertical: 11, paddingHorizontal: 2 }, send: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.green, alignItems: 'center', justifyContent: 'center' }, footer: { color: C.muted, fontSize: 10, textAlign: 'center', marginTop: 8 },
  bubble: { padding: 14, borderRadius: 16, maxWidth: '90%' }, userBubble: { alignSelf: 'flex-end', backgroundColor: '#20392E' }, assistantBubble: { alignSelf: 'flex-start', width:'100%', maxWidth:'100%', backgroundColor: C.panel }, messageLabel: { color: C.green, fontSize: 12, marginBottom: 6 }, message: { color: C.text, fontSize: 15, lineHeight: 22 },
  overlay: { flex: 1, flexDirection: 'row', backgroundColor: '#0009' }, drawer: { width: '82%', maxWidth: 340, backgroundColor: C.bg, padding: 14 }, drawerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }, historyTitle: { color: C.muted, fontSize: 11, marginTop: 24, marginBottom: 10 }, history: { padding: 12, borderRadius: 10, marginBottom: 4 },
});
