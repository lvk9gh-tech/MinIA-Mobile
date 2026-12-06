import React, { useState } from 'react';
import { Image, View, Text, TextInput, Pressable, ScrollView, KeyboardAvoidingView, Platform, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { supabase } from '../lib/supabase';
export function AuthScreen() {
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [success, setSuccess] = useState(false);
  async function submit() {
    if (!supabase || busy) return;
    setSuccess(false); setNotice('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim()) || !password) { setNotice('Preencha o e-mail e a senha.'); return; }
    if (register && (password.length < 8 || password !== confirm)) { setNotice('Use pelo menos 8 caracteres e confirme a mesma senha.'); return; }
    setBusy(true);
    try {
      const credentials = { email: email.trim(), password };
      const { data, error } = register ? await supabase.auth.signUp(credentials) : await supabase.auth.signInWithPassword(credentials);
      if (error) {
        setNotice(error.code === 'email_not_confirmed' ? 'Confirme seu e-mail antes de entrar.' : error.code === 'invalid_credentials' ? 'E-mail ou senha inválidos.' : 'Não foi possível concluir. Confira os dados e tente novamente.');
      } else if (register && !data.session) {
        setSuccess(true); setNotice('Se o cadastro estiver disponível, você receberá um e-mail de confirmação. Depois, entre com sua conta.'); setRegister(false); setPassword(''); setConfirm('');
      }
    } catch { setNotice('Falha de conexão. Tente novamente.'); }
    finally { setBusy(false); }
  }
  return <SafeAreaView style={s.safe}><StatusBar style="light"/><KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==='ios'?'padding':'height'}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
    <View style={s.hero}><Image source={require("../../assets/minia-logo.png")} style={{width:180,height:158}} resizeMode="contain" accessibilityLabel="Min.Ia"/><Text style={s.muted}>Inteligência sem complicações.</Text></View>
    <View style={s.panel}><Text style={s.heading}>{register?'Crie sua conta':'Bem-vindo de volta'}</Text>
    {!supabase && <Text style={s.error}>Configure a URL e a chave pública do Supabase no arquivo .env.</Text>}
    <Text style={s.label}>E-mail</Text><TextInput style={s.input} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} editable={!busy} placeholder="voce@email.com" placeholderTextColor="#9BA7B5"/>
    <Text style={s.label}>Senha</Text><TextInput style={s.input} value={password} onChangeText={setPassword} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} editable={!busy} placeholder="Sua senha" placeholderTextColor="#9BA7B5"/>
    {register && <><Text style={s.label}>Confirmar senha</Text><TextInput style={s.input} value={confirm} onChangeText={setConfirm} secureTextEntry={!show} autoCapitalize="none" editable={!busy} placeholder="Repita sua senha" placeholderTextColor="#9BA7B5"/></>}
    <Pressable onPress={()=>setShow(v=>!v)}><Text style={s.link}>{show?'Ocultar senha':'Mostrar senha'}</Text></Pressable>
    {!!notice && <Text accessibilityLiveRegion="polite" style={success?s.link:s.error}>{notice}</Text>}
    <Pressable disabled={busy||!supabase} style={[s.button,(busy||!supabase)&&{opacity:.5}]} onPress={submit}>{busy?<ActivityIndicator color="#0D1117"/>:<Text style={s.buttonText}>{register?'Criar conta':'Entrar'}</Text>}</Pressable>
    <Pressable disabled={busy} onPress={()=>{setRegister(v=>!v);setNotice('');setPassword('');setConfirm('');}}><Text style={s.link}>{register?'Já tem conta? Entrar':'Não tem conta? Cadastre-se'}</Text></Pressable></View>
    <Text style={s.muted}>Min.Ia Mobile · 0.3.1</Text>
  </ScrollView></KeyboardAvoidingView></SafeAreaView>;
}
const s=StyleSheet.create({safe:{flex:1,backgroundColor:'#0D1117'},content:{flexGrow:1,justifyContent:'center',padding:20,gap:24},hero:{alignItems:'center',gap:8},title:{color:'#E6EDF3',fontSize:34,fontWeight:'700'},muted:{color:'#9BA7B5',textAlign:'center'},panel:{backgroundColor:'#161B22',borderColor:'#30363D',borderWidth:1,borderRadius:20,padding:20,gap:12,width:'100%',maxWidth:480,alignSelf:'center'},heading:{color:'#E6EDF3',fontSize:23,fontWeight:'700'},label:{color:'#E6EDF3',fontSize:14},input:{backgroundColor:'#0D1117',borderColor:'#30363D',borderWidth:1,borderRadius:12,padding:14,color:'#E6EDF3',fontSize:16},link:{color:'#8CE9B2',paddingVertical:8,textAlign:'center'},error:{color:'#FFAAAA'},button:{backgroundColor:'#8CE9B2',borderRadius:12,minHeight:48,alignItems:'center',justifyContent:'center'},buttonText:{color:'#0D1117',fontWeight:'700',fontSize:16}});
