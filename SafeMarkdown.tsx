import React from 'react';
import * as FS from 'expo-file-system/legacy';
import { Alert, Platform } from 'react-native';
const extensions: Record<string,string> = {python:'py',py:'py',javascript:'js',js:'js',typescript:'ts',ts:'ts',tsx:'tsx',jsx:'jsx',html:'html',css:'css',java:'java',c:'c',cpp:'cpp',csharp:'cs',lua:'lua',luau:'luau',sql:'sql',php:'php',kotlin:'kt',rust:'rs',go:'go',swift:'swift',json:'json',bash:'sh'};
async function saveCode(value:string, language:string) {
 try { const ext=extensions[language.toLowerCase()] || 'txt'; const name='minia-'+Date.now(); if(Platform.OS!=='android') {Alert.alert('Exportação','Disponível no Android. Use Copiar código.');return;} const access=await FS.StorageAccessFramework.requestDirectoryPermissionsAsync(); if(!access.granted)return; const uri=await FS.StorageAccessFramework.createFileAsync(access.directoryUri,name+'.'+ext,'text/plain'); await FS.StorageAccessFramework.writeAsStringAsync(uri,value,{encoding:FS.EncodingType.UTF8}); Alert.alert('Arquivo salvo',name+'.'+ext); } catch {Alert.alert('Exportação','Não foi possível salvar. Use Copiar código.');}
}
function highlight(value:string){ if(value.length>12000)return value; return value.split(/(\b(?:const|let|var|def|class|return|if|else|for|while|import|from|function|async|await|public|private|local|end|then|true|false|null|None|print|SELECT|FROM|WHERE)\b|\b\d+(?:\.\d+)?\b)/g).map((part,i)=><Text key={i} style={i%2?{color:'#8CE9B2'}:undefined}>{part}</Text>); }
import { View, Text, ScrollView, Pressable, StyleSheet } from 'react-native';

// Deliberately limited Markdown subset; no HTML, remote images or automatic links.
function inline(text: string) {
  return text.split(/(`[^`\n]{1,500}`|\*\*[^*\n]{1,500}\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4
      ? <Text key={i} style={styles.bold}>{part.slice(2,-2)}</Text>
      : part.startsWith('`') && part.endsWith('`') && part.length > 2
      ? <Text key={i} style={styles.inline}>{part.slice(1,-1)}</Text>
      : part);
}
function SafeMarkdown({ text, onCopy, allowSave = false }: { text: string; allowSave?:boolean; onCopy: (text: string) => void | Promise<void> }) {
  const blocks = React.useMemo(() => {
    const lines = text.slice(0, 60000).split(/\r?\n/);
    const result: {kind: 'text' | 'code'; value: string; language:string; closed:boolean}[] = [];
    let code = false; let language=''; let buffer: string[] = [];
    const flush = (closed=false) => { if (buffer.length) result.push({kind: code ? 'code' : 'text', value: buffer.join('\n'), language, closed}); buffer = []; };
    for (const line of lines) {
      if ((!code && /^\s*```/.test(line)) || (code && /^\s*```\s*$/.test(line))) { flush(code); code = !code; language=code ? line.trim().slice(3).trim().split(/\s+/)[0] : '';  }
      else buffer.push(line);
    }
    flush(); return result;
  }, [text]);
  return <View style={{gap:8}}>{blocks.map((block, i) => block.kind === 'code' ?
    <View key={i} style={styles.code}><Text style={styles.copy}>{block.language || "Código"}</Text><Pressable onPress={() => onCopy(block.value)}><Text style={styles.copy}>Copiar código</Text></Pressable><>{allowSave && block.closed && <Pressable onPress={()=>void saveCode(block.value,block.language)}><Text style={styles.copy}>Salvar arquivo</Text></Pressable>}</><ScrollView horizontal><Text selectable style={styles.mono}>{highlight(block.value)}</Text></ScrollView></View>
    : <View key={i}>{block.value.split('\n').map((line,j) => {
      const heading = /^(#{1,6})\s+/.exec(line);
      const value = heading ? line.slice(heading[0].length) : line.replace(/^\s*[-*+]\s+/, '• ');
      return <Text selectable key={j} style={[styles.text, heading && styles.heading]}>{inline(value) || ' '}</Text>;
    })}</View>)}{text.length > 60000 && <Text style={styles.text}>Exibição limitada. Use Copiar resposta para obter o texto completo.</Text>}</View>;
}
const styles = StyleSheet.create({text:{color:'#E6EDF3',fontSize:15,lineHeight:22},heading:{fontWeight:'700',fontSize:19,marginTop:8},bold:{fontWeight:'700'},inline:{fontFamily:'monospace',color:'#8CE9B2',backgroundColor:'#0D1117'},code:{backgroundColor:'#0D1117',padding:10,borderRadius:8},copy:{color:'#8CE9B2',marginBottom:8},mono:{color:'#E6EDF3',fontFamily:'monospace'}});

export default React.memo(SafeMarkdown);
