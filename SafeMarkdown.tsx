import React from 'react';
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
export default function SafeMarkdown({ text, onCopy }: { text: string; onCopy: (text: string) => void | Promise<void> }) {
  const blocks = React.useMemo(() => {
    const lines = text.slice(0, 60000).split(/\r?\n/);
    const result: {kind: 'text' | 'code'; value: string}[] = [];
    let code = false; let buffer: string[] = [];
    const flush = () => { if (buffer.length) result.push({kind: code ? 'code' : 'text', value: buffer.join('\n')}); buffer = []; };
    for (const line of lines) {
      if ((!code && /^\s*```/.test(line)) || (code && /^\s*```\s*$/.test(line))) { flush(); code = !code; }
      else buffer.push(line);
    }
    flush(); return result;
  }, [text]);
  return <View style={{gap:8}}>{blocks.map((block, i) => block.kind === 'code' ?
    <View key={i} style={styles.code}><Pressable onPress={() => onCopy(block.value)}><Text style={styles.copy}>Copiar código</Text></Pressable><ScrollView horizontal><Text selectable style={styles.mono}>{block.value}</Text></ScrollView></View>
    : <View key={i}>{block.value.split('\n').map((line,j) => {
      const heading = /^(#{1,6})\s+/.exec(line);
      const value = heading ? line.slice(heading[0].length) : line.replace(/^\s*[-*+]\s+/, '• ');
      return <Text selectable key={j} style={[styles.text, heading && styles.heading]}>{inline(value) || ' '}</Text>;
    })}</View>)}{text.length > 60000 && <Text style={styles.text}>Exibição limitada. Use Copiar resposta para obter o texto completo.</Text>}</View>;
}
const styles = StyleSheet.create({text:{color:'#E6EDF3',fontSize:15,lineHeight:22},heading:{fontWeight:'700',fontSize:19,marginTop:8},bold:{fontWeight:'700'},inline:{fontFamily:'monospace',color:'#8CE9B2',backgroundColor:'#0D1117'},code:{backgroundColor:'#0D1117',padding:10,borderRadius:8},copy:{color:'#8CE9B2',marginBottom:8},mono:{color:'#E6EDF3',fontFamily:'monospace'}});
