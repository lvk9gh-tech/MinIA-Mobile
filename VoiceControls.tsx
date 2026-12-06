import { apiBase } from './src/lib/api';
import React, {useEffect,useRef,useState} from 'react';
import {Alert,Pressable,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {AudioModule,RecordingPresets,setAudioModeAsync,useAudioRecorder,useAudioRecorderState} from 'expo-audio';
import * as Speech from 'expo-speech';
import * as FS from 'expo-file-system/legacy';
import { File } from 'expo-file-system';
import {fetch as expoFetch} from 'expo/fetch';

type Props={disabled:boolean;onBusy:(v:boolean)=>void;onText:(s:string)=>void;authorize:()=>Promise<boolean>;getToken:()=>Promise<string|undefined>};
const confirm=()=>new Promise<boolean>(resolve=>Alert.alert('Enviar gravação?','O áudio será enviado à Groq para transcrição.',[{text:'Cancelar',style:'cancel',onPress:()=>resolve(false)},{text:'Autorizar envio',onPress:()=>resolve(true)}],{cancelable:true,onDismiss:()=>resolve(false)}));
export function VoiceControls(p:Props){
 const recorder=useAudioRecorder(RecordingPresets.HIGH_QUALITY);
 const status=useAudioRecorderState(recorder,250);
 const [phase,setPhase]=useState<'idle'|'starting'|'recording'|'processing'>('idle');
 const lock=useRef(false), timer=useRef<ReturnType<typeof setTimeout>|null>(null), alive=useRef(true), request=useRef<AbortController|null>(null);
 const clean=async(uri:string|null)=>{if(uri && FS.cacheDirectory && uri.startsWith(FS.cacheDirectory)) await FS.deleteAsync(uri,{idempotent:true}).catch(()=>{});};
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(timer.current)clearTimeout(timer.current);request.current?.abort();void recorder.stop().catch(()=>{}).finally(()=>{void clean(recorder.uri);});};},[recorder]);
 function reset(){lock.current=false;if(alive.current){setPhase('idle');p.onBusy(false);}}
 async function finish(send:boolean){
  if(lock.current)return;lock.current=true;setPhase('processing');if(timer.current)clearTimeout(timer.current);
  let uri:string|null=null;
  try{await recorder.stop();uri=recorder.uri;await setAudioModeAsync({allowsRecording:false});if(!send||!alive.current)return;
   if(!uri)throw new Error('Gravação indisponível.');
   if(!await p.authorize())throw new Error('Autorize áudio em Privacidade e dados.');
   if(!await confirm()||!alive.current)return;
   const info=await FS.getInfoAsync(uri);if(!info.exists||info.isDirectory||!info.size||info.size>5*1024*1024)throw new Error('Áudio vazio ou acima de 5 MB.');
   const token=await p.getToken();const base=apiBase();if(!token||!base)throw new Error('Sessão ou API indisponível.');
   const form=new FormData();form.append('audio',new File(uri),'gravacao.m4a');
   const controller=new AbortController();request.current=controller;const timeout=setTimeout(()=>controller.abort(),90000);
   try{const res=await expoFetch(base.replace(/\/$/,'')+'/audio/transcribe',{method:'POST',headers:{Authorization:'Bearer '+token},body:form,signal:controller.signal});const data=await res.json();if(!res.ok||typeof data.text!=='string')throw new Error(typeof data.detail==='string'?data.detail:'Falha na transcrição.');if(alive.current)p.onText(data.text);}finally{clearTimeout(timeout);request.current=null;}
  }catch(e){if(alive.current)Alert.alert('Áudio',e instanceof Error?e.message:'Falha na gravação.');}finally{await clean(uri||recorder.uri);reset();}
 }
 async function start(){if(lock.current||p.disabled||phase!=='idle')return;lock.current=true;p.onBusy(true);setPhase('starting');try{if(!await p.authorize())throw new Error('Autorize áudio em Privacidade e dados.');if(!alive.current)return;if(!(await AudioModule.requestRecordingPermissionsAsync()).granted)throw new Error('Autorize o microfone nas configurações.');await Speech.stop();await setAudioModeAsync({allowsRecording:true,playsInSilentMode:true});await recorder.prepareToRecordAsync();if(!alive.current){await recorder.stop().catch(()=>{});await setAudioModeAsync({allowsRecording:false}).catch(()=>{});await clean(recorder.uri);return;}recorder.record();setPhase('recording');lock.current=false;timer.current=setTimeout(()=>void finish(true),60000);}catch(e){await recorder.stop().catch(()=>{});await clean(recorder.uri);await setAudioModeAsync({allowsRecording:false}).catch(()=>{});if(alive.current)Alert.alert('Microfone',e instanceof Error?e.message:'Falha ao gravar.');reset();}}
 return <View style={{flexDirection:'row',alignItems:'center'}}>{phase==='recording'&&<><Text style={{color:'#8CE9B2'}}>{Math.min(60,Math.floor(status.durationMillis/1000))}s</Text><Pressable accessibilityLabel="Cancelar gravação" onPress={()=>void finish(false)} style={{padding:8}}><Ionicons name="close" size={22} color="#E6EDF3"/></Pressable></>}<Pressable accessibilityLabel={phase==='recording'?'Finalizar gravação':'Microfone'} disabled={phase==='starting'||phase==='processing'||(phase==='idle'&&p.disabled)} onPress={()=>phase==='recording'?void finish(true):void start()} style={{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center'}}><Ionicons name={phase==='recording'?'stop-circle-outline':phase==='processing'?'hourglass-outline':'mic-outline'} size={24} color={phase==='recording'?'#8CE9B2':'#9BA7B5'}/></Pressable></View>;
}
export function SpeakButton({text}:{text:string}){const [playing,setPlaying]=useState(false);useEffect(()=>()=>{void Speech.stop();},[]);return <Pressable onPress={async()=>{try{await Speech.stop();if(playing){setPlaying(false);return;}setPlaying(true);const chunks=text.match(/[\s\S]{1,1800}/g)||[];chunks.forEach((chunk,i)=>Speech.speak(chunk,{language:'pt-BR',onDone:()=>{if(i===chunks.length-1)setPlaying(false);},onStopped:()=>setPlaying(false),onError:()=>setPlaying(false)}));}catch{setPlaying(false);Alert.alert('Voz','Não foi possível reproduzir a resposta.');}}}><Text style={{color:'#8CE9B2',paddingTop:8}}>{playing?'Parar leitura':'Ouvir resposta'}</Text></Pressable>;}
