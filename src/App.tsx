/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { GoogleGenAI, GenerateContentResponse, ThinkingLevel } from "@google/genai";
import { 
  Mic, 
  Square, 
  Sparkles, 
  Brain, 
  Image as ImageIcon, 
  MessageSquare, 
  History, 
  Trash2, 
  ChevronRight,
  Loader2
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

// --- Utility ---
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// --- Types ---
interface DreamEntry {
  id: string;
  timestamp: number;
  transcription: string;
  imageUrl?: string;
  interpretation?: string;
  messages: { role: 'user' | 'model'; text: string }[];
}

// --- AI Studio API Key Helpers ---
declare global {
  interface Window {
    aistudio: {
      hasSelectedApiKey: () => Promise<boolean>;
      openSelectKey: () => Promise<void>;
    };
  }
}

export default function App() {
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentDream, setCurrentDream] = useState<DreamEntry | null>(null);
  const [history, setHistory] = useState<DreamEntry[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem('dream_history');
    if (saved) setHistory(JSON.parse(saved));
  }, []);

  useEffect(() => {
    localStorage.setItem('dream_history', JSON.stringify(history));
  }, [history]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentDream?.messages]);

  useEffect(() => {
    if (isRecording) {
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
      setRecordingTime(0);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isRecording]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        } 
      });
      
      // Detect supported MIME types
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') 
        ? 'audio/webm;codecs=opus' 
        : MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
          ? 'audio/ogg;codecs=opus'
          : '';

      const recorder = new MediaRecorder(stream, {
        mimeType: mimeType || undefined,
        audioBitsPerSecond: 128000
      });
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: recorder.mimeType });
        if (audioBlob.size < 1000) {
          setError("Recording too short. Please try again.");
          setIsProcessing(false);
          return;
        }
        processDream(audioBlob);
      };

      recorder.start();
      setIsRecording(true);
    } catch (err) {
      console.error("Error accessing microphone:", err);
      setError("Microphone access denied or not available.");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
    }
  };

  const processDream = async (audioBlob: Blob) => {
    setIsProcessing(true);
    setError(null);
    try {
      const reader = new FileReader();
      reader.readAsDataURL(audioBlob);
      reader.onloadend = async () => {
        try {
          const base64Audio = (reader.result as string).split(',')[1];
          const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
          
          // 1. Transcribe with high accuracy
          const transcriptionResponse = await ai.models.generateContent({
            model: 'gemini-3.1-pro-preview',
            contents: {
              parts: [
                { inlineData: { data: base64Audio, mimeType: audioBlob.type } },
                { text: "Verbatim transcription required. Transcribe every word spoken in this audio recording exactly as it is said. Do not summarize, do not correct grammar, and do not add any interpretation. If there is no speech, respond with 'No clear dream recorded'." }
              ]
            },
            config: {
              systemInstruction: "You are a professional verbatim transcriptionist. Your goal is to provide a 100% accurate text representation of the provided audio."
            }
          });
          
          const transcription = transcriptionResponse.text?.trim() || "No transcription available.";
          
          if (transcription === "No clear dream recorded") {
            setError("Could not understand the recording. Please speak clearly.");
            setIsProcessing(false);
            return;
          }

          // 2. Interpret & Explain
          const interpretationResponse = await ai.models.generateContent({
            model: 'gemini-3-flash-preview',
            contents: `You are a professional dream analyst. Explain this dream in depth using Jungian psychology. 
            Identify core archetypes, hidden symbols, and the underlying emotional message. 
            Structure your response with clear, beautiful headings: 'The Narrative', 'Archetypal Analysis', 'Symbolic Meaning', and 'The Subconscious Message'.
            
            Dream: ${transcription}`,
            config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          });
          const interpretation = interpretationResponse.text || "Analysis unavailable.";

          // 3. Generate Image
          let imageUrl = undefined;
          try {
            const imageResponse = await ai.models.generateContent({
              model: 'gemini-2.5-flash-image',
              contents: {
                parts: [{ text: `A surrealist, dreamlike digital painting representing the core emotional theme of this dream: ${transcription}. Style: ethereal, symbolic, high detail, cinematic lighting.` }]
              },
              config: {
                imageConfig: {
                  aspectRatio: "16:9"
                }
              }
            });
            
            for (const part of imageResponse.candidates?.[0]?.content?.parts || []) {
              if (part.inlineData) {
                imageUrl = `data:image/png;base64,${part.inlineData.data}`;
                break;
              }
            }
          } catch (err) {
            console.error("Image generation failed:", err);
          }

          const newEntry: DreamEntry = {
            id: Date.now().toString(),
            timestamp: Date.now(),
            transcription,
            interpretation,
            imageUrl,
            messages: []
          };

          setCurrentDream(newEntry);
          setHistory(prev => [newEntry, ...prev]);
        } catch (err) {
          console.error("AI Processing error:", err);
          setError("Failed to process the dream. Please try again.");
        } finally {
          setIsProcessing(false);
        }
      };
    } catch (err) {
      console.error("File reading error:", err);
      setError("Error reading audio data.");
      setIsProcessing(false);
    }
  };

  const sendMessage = async () => {
    if (!chatInput.trim() || !currentDream) return;

    const userMsg = { role: 'user' as const, text: chatInput };
    const updatedMessages = [...currentDream.messages, userMsg];
    
    setCurrentDream({ ...currentDream, messages: updatedMessages });
    setChatInput('');

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const chat = ai.chats.create({
        model: 'gemini-3-flash-preview',
        config: {
          systemInstruction: `You are a dream analyst specializing in Jungian archetypes and symbolic interpretation. The user is asking follow-up questions about their dream: "${currentDream.transcription}". Provide insightful, psychological explanations for the symbols they mention.`
        }
      });

      // Send history
      for (const msg of currentDream.messages) {
        await chat.sendMessage({ message: msg.text });
      }
      
      const response = await chat.sendMessage({ message: chatInput });
      const modelMsg = { role: 'model' as const, text: response.text || "I'm not sure how to interpret that." };
      
      setCurrentDream(prev => prev ? { ...prev, messages: [...prev.messages, modelMsg] } : null);
    } catch (err) {
      console.error("Chat error:", err);
    }
  };

  const deleteEntry = (id: string) => {
    setHistory(prev => prev.filter(e => e.id !== id));
    if (currentDream?.id === id) setCurrentDream(null);
  };

  return (
    <div className="min-h-screen bg-dream-bg text-dream-ink font-sans selection:bg-dream-accent/30 overflow-x-hidden">
      {/* Immersive Background */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(255,78,0,0.02),transparent_70%)]" />
        <div className="absolute top-[-20%] left-[-10%] w-[70%] h-[70%] atmosphere-glow opacity-40 animate-pulse-glow" />
        <div className="absolute bottom-[-20%] right-[-10%] w-[60%] h-[60%] atmosphere-glow opacity-20 rotate-180" />
        
        {/* Dream Dust Particles */}
        {[...Array(20)].map((_, i) => (
          <motion.div
            key={i}
            initial={{ 
              x: Math.random() * 100 + "%", 
              y: Math.random() * 100 + "%",
              opacity: Math.random() * 0.3,
              scale: Math.random() * 0.5 + 0.5
            }}
            animate={{ 
              y: [null, "-20%", "120%"],
              x: [null, (Math.random() - 0.5) * 20 + "%"],
              opacity: [0, 0.4, 0]
            }}
            transition={{ 
              duration: Math.random() * 30 + 20, 
              repeat: Infinity, 
              ease: "linear",
              delay: Math.random() * 10
            }}
            className="absolute w-1 h-1 bg-white rounded-full blur-[2px]"
          />
        ))}
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-6 md:px-12 py-12">
        {/* Editorial Header */}
        <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-12 mb-32">
          <div className="space-y-6">
            <motion.div
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              className="text-micro flex items-center gap-3"
            >
              <Sparkles size={12} className="text-dream-accent" />
              The Subconscious Archive
            </motion.div>
            <div className="relative">
              <motion.h1 
                initial={{ opacity: 0, scale: 1.2, y: 40 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
                className="text-[22vw] lg:text-[12rem] text-display opacity-90"
              >
                Morpheus
              </motion.h1>
              <motion.div 
                initial={{ width: 0 }}
                animate={{ width: "100%" }}
                transition={{ delay: 0.5, duration: 1.5 }}
                className="h-px bg-gradient-to-r from-dream-accent/50 to-transparent mt-[-1vw] lg:mt-[-1rem]"
              />
            </div>
            <p className="text-sm font-light opacity-50 max-w-md leading-relaxed tracking-wide">
              A portal to your inner world. Record, visualize, and decode the symbols of your sleep through the lens of Jungian archetypes.
            </p>
          </div>

          <div className="flex items-center gap-6">
            <div className="glass-panel rounded-full px-5 py-2.5 flex items-center gap-4">
              <span className="text-[9px] uppercase tracking-[0.3em] font-black opacity-30">Status</span>
              <div className="flex items-center gap-2.5">
                <div className="w-2 h-2 rounded-full bg-green-500 shadow-[0_0_10px_rgba(34,197,94,0.5)] animate-pulse" />
                <span className="text-[10px] font-mono opacity-60 tracking-tighter">Neural Link Active</span>
              </div>
            </div>
          </div>
        </header>

        <main className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-20 items-start">
          {/* Main Stage */}
          <section className="space-y-32">
            {/* Hardware-Style Recorder */}
            <div className="relative max-w-xl mx-auto w-full">
              <div className="absolute -inset-20 bg-dream-accent/5 rounded-full blur-[120px] opacity-40 animate-pulse-glow" />
              
              <div className="glass-card rounded-[48px] p-16 md:p-24 flex flex-col items-center text-center relative overflow-hidden group">
                {/* Technical Grid Overlay */}
                <div className="absolute inset-0 opacity-[0.05] pointer-events-none" 
                     style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,0.1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.1) 1px, transparent 1px)', backgroundSize: '40px 40px' }} />
                
                <AnimatePresence mode="wait">
                  {isProcessing ? (
                    <motion.div 
                      key="processing"
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 1.1 }}
                      className="flex flex-col items-center gap-10"
                    >
                      <div className="relative w-32 h-32 flex items-center justify-center">
                        <Loader2 className="w-full h-full text-dream-accent animate-spin stroke-[0.5px]" />
                        <div className="absolute inset-4 border border-dream-accent/20 rounded-full animate-ping" />
                        <div className="absolute inset-0 atmosphere-glow opacity-30" />
                      </div>
                      <div className="space-y-4">
                        <h3 className="text-4xl font-serif italic tracking-tight">Decoding...</h3>
                        <p className="text-xs text-micro">Extracting archetypes from the ether</p>
                      </div>
                    </motion.div>
                  ) : (
                    <motion.div 
                      key="recorder"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="flex flex-col items-center gap-12"
                    >
                      <div className="relative p-4">
                        {/* Radial Tracks */}
                        <div className="absolute inset-0 radial-track opacity-20 animate-[spin_20s_linear_infinite]" />
                        <div className="absolute inset-4 radial-track opacity-10 animate-[spin_15s_linear_infinite_reverse]" />
                        
                        <button
                          onClick={isRecording ? stopRecording : startRecording}
                          className={cn(
                            "relative w-36 h-36 rounded-full flex items-center justify-center transition-all duration-700 ease-out group/btn z-10",
                            isRecording 
                              ? "bg-dream-accent shadow-[0_0_80px_rgba(255,78,0,0.6)] scale-105" 
                              : "bg-white/5 hover:bg-white/10 border border-white/10"
                          )}
                        >
                          {isRecording ? (
                            <Square size={40} fill="white" className="text-white" />
                          ) : (
                            <Mic size={40} className="group-hover/btn:scale-110 transition-transform duration-500" />
                          )}
                          
                          {isRecording && (
                            <motion.div 
                              animate={{ scale: [1, 2], opacity: [0.6, 0] }}
                              transition={{ repeat: Infinity, duration: 2, ease: "easeOut" }}
                              className="absolute inset-0 rounded-full border-2 border-dream-accent"
                            />
                          )}
                        </button>
                      </div>
                      
                      <div className="space-y-4">
                        <div className="flex flex-col items-center gap-2">
                          <h3 className="text-5xl font-serif italic tracking-tighter">
                            {isRecording ? formatTime(recordingTime) : "Speak Now"}
                          </h3>
                          <div className="h-0.5 w-12 bg-dream-accent/30 rounded-full" />
                        </div>
                        <p className="text-micro">
                          {isRecording ? "Capturing subconscious waves" : "Transcribe your dream before it fades"}
                        </p>
                        
                        {error && (
                          <motion.div 
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="bg-red-500/10 border border-red-500/20 rounded-full px-6 py-2 mt-8"
                          >
                            <p className="text-[10px] text-red-400 font-black uppercase tracking-[0.2em]">
                              {error}
                            </p>
                          </motion.div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Active Dream Display */}
            <AnimatePresence>
              {currentDream && (
                <motion.div
                  initial={{ opacity: 0, y: 100 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-32 pb-40"
                >
                  {/* Magazine Hero Section */}
                  <div className="space-y-16">
                    <div className="relative aspect-[16/7] rounded-[48px] overflow-hidden glass-card group">
                      {currentDream.imageUrl ? (
                        <>
                          <img 
                            src={currentDream.imageUrl} 
                            alt="Dream visualization" 
                            className="w-full h-full object-cover transition-transform duration-[10s] group-hover:scale-110"
                            referrerPolicy="no-referrer"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-dream-bg via-dream-bg/20 to-transparent" />
                        </>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-8 opacity-10">
                          <Sparkles size={80} strokeWidth={0.5} className="animate-pulse" />
                          <p className="text-micro tracking-[0.5em]">Generating Visual Echo</p>
                        </div>
                      )}
                      
                      <div className="absolute bottom-12 left-12 right-12 flex items-end justify-between gap-12">
                        <div className="space-y-4 max-w-2xl">
                          <div className="text-micro text-dream-accent">Visual Interpretation</div>
                          <h2 className="text-5xl md:text-7xl font-serif italic text-white leading-tight">
                            The Dreamscape
                          </h2>
                        </div>
                        <div className="text-[11px] font-mono opacity-40 text-right space-y-1">
                          <div className="uppercase tracking-widest">Captured</div>
                          <div>{new Date(currentDream.timestamp).toLocaleTimeString()}</div>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.5fr] gap-20">
                      <div className="space-y-10">
                        <div className="space-y-4">
                          <div className="text-micro">The Narrative</div>
                          <div className="h-px w-12 bg-dream-accent/50" />
                        </div>
                        <blockquote className="text-3xl font-serif italic leading-relaxed text-white/90 border-l-4 border-dream-accent/20 pl-10 py-4">
                          "{currentDream.transcription}"
                        </blockquote>
                      </div>

                      <div className="space-y-10">
                        <div className="space-y-4">
                          <div className="text-micro">Psychological Analysis</div>
                          <div className="h-px w-12 bg-dream-accent/50" />
                        </div>
                        <div className="glass-card rounded-[40px] p-12 md:p-16 prose prose-invert max-w-none">
                          <div className="font-serif text-xl leading-relaxed text-dream-ink/90 selection:bg-dream-accent/40">
                            <Markdown>{currentDream.interpretation}</Markdown>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Chat Section - Glass Morphism */}
                  <div className="max-w-4xl mx-auto w-full space-y-12">
                    <div className="flex items-center justify-center gap-6">
                      <div className="h-px flex-1 bg-white/5" />
                      <div className="text-micro">Symbolic Inquiry</div>
                      <div className="h-px flex-1 bg-white/5" />
                    </div>

                    <div className="glass-card rounded-[56px] flex flex-col h-[700px] overflow-hidden relative shadow-2xl">
                      <div className="flex-1 overflow-y-auto p-10 md:p-16 space-y-10 mask-fade-y scrollbar-thin">
                        {currentDream.messages.length === 0 && (
                          <div className="h-full flex flex-col items-center justify-center text-center opacity-20 space-y-8">
                            <div className="w-24 h-24 rounded-full border border-white/10 flex items-center justify-center animate-float">
                              <MessageSquare size={40} strokeWidth={0.5} />
                            </div>
                            <div className="space-y-3">
                              <p className="text-2xl font-serif italic">Initiate Dialogue</p>
                              <p className="text-[10px] uppercase tracking-[0.3em]">Ask about a shadow, a bird, or a feeling.</p>
                            </div>
                          </div>
                        )}
                        {currentDream.messages.map((msg, i) => (
                          <motion.div 
                            key={i}
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            className={cn(
                              "flex flex-col max-w-[80%]",
                              msg.role === 'user' ? "ml-auto items-end" : "items-start"
                            )}
                          >
                            <div className={cn(
                              "px-8 py-5 rounded-[32px] text-sm leading-relaxed shadow-xl",
                              msg.role === 'user' 
                                ? "bg-dream-accent text-white rounded-tr-none font-medium" 
                                : "bg-white/[0.03] border border-white/10 text-dream-ink rounded-tl-none font-serif italic text-lg"
                            )}>
                              {msg.text}
                            </div>
                            <span className="text-[9px] uppercase tracking-[0.4em] opacity-30 mt-3 px-4">
                              {msg.role === 'user' ? 'Seeker' : 'The Oracle'}
                            </span>
                          </motion.div>
                        ))}
                        <div ref={chatEndRef} />
                      </div>
                      
                      <div className="p-8 md:p-10 bg-white/[0.01] border-t border-white/5">
                        <div className="relative flex items-center">
                          <input 
                            type="text"
                            value={chatInput}
                            onChange={(e) => setChatInput(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
                            placeholder="Descend deeper into the symbol..."
                            className="w-full bg-white/[0.03] border border-white/10 rounded-full pl-10 pr-20 py-6 text-base focus:outline-none focus:border-dream-accent/40 transition-all placeholder:opacity-20 font-light"
                          />
                          <button 
                            onClick={sendMessage}
                            disabled={!chatInput.trim()}
                            className="absolute right-4 w-14 h-14 rounded-full bg-dream-accent flex items-center justify-center hover:scale-105 active:scale-95 transition-all disabled:opacity-30 disabled:grayscale"
                          >
                            <ChevronRight size={28} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </section>

          {/* Elegant Sidebar */}
          <aside className="space-y-16 sticky top-12">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-micro">Archive</h2>
                <div className="h-px w-12 bg-dream-accent/50" />
              </div>
              {history.length > 0 && (
                <button 
                  onClick={() => {
                    if (window.confirm("Are you sure you want to clear your entire dream archive? This cannot be undone.")) {
                      setHistory([]);
                      setCurrentDream(null);
                    }
                  }}
                  className="text-[9px] uppercase tracking-widest opacity-30 hover:opacity-100 hover:text-red-400 transition-all"
                >
                  Clear All
                </button>
              )}
            </div>

            <div className="space-y-8 max-h-[calc(100vh-250px)] overflow-y-auto pr-6 scrollbar-thin mask-fade-top">
              {history.length === 0 && (
                <div className="py-24 text-center opacity-20 border border-dashed border-white/10 rounded-[40px]">
                  <p className="text-micro">Archive Empty</p>
                </div>
              )}
              {history.map((entry) => (
                <motion.div 
                  key={entry.id}
                  layout
                  initial={{ opacity: 0, x: 30 }}
                  animate={{ opacity: 1, x: 0 }}
                  onClick={() => setCurrentDream(entry)}
                  className={cn(
                    "group relative p-8 rounded-[40px] border transition-all duration-700 cursor-pointer",
                    currentDream?.id === entry.id 
                      ? "bg-white/[0.08] border-white/20 shadow-[0_20px_40px_rgba(0,0,0,0.3)] scale-[1.02]" 
                      : "bg-white/[0.02] border-white/5 hover:bg-white/[0.05] hover:border-white/10"
                  )}
                >
                  <div className="flex justify-between items-start mb-6">
                    <div className="space-y-1.5">
                      <div className="text-[10px] uppercase tracking-[0.3em] font-black text-dream-accent">
                        {new Date(entry.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                      </div>
                      <div className="text-[9px] font-mono opacity-20 tracking-tighter">
                        REF: {entry.id.slice(-6)}
                      </div>
                    </div>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteEntry(entry.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-2.5 hover:text-red-400 transition-all hover:bg-red-500/10 rounded-full"
                    >
                      <Trash2 size={16} strokeWidth={1.5} />
                    </button>
                  </div>
                  
                  <p className="text-lg font-serif italic line-clamp-2 opacity-80 mb-8 leading-relaxed">
                    "{entry.transcription}"
                  </p>
                  
                  <div className="flex items-center gap-4">
                    {entry.imageUrl && (
                      <div className="w-11 h-11 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-dream-accent shadow-inner">
                        <ImageIcon size={18} strokeWidth={1} />
                      </div>
                    )}
                    {entry.interpretation && (
                      <div className="w-11 h-11 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-dream-accent shadow-inner">
                        <Brain size={18} strokeWidth={1} />
                      </div>
                    )}
                    <div className="flex-1" />
                    <ChevronRight size={20} className="opacity-0 group-hover:opacity-40 transition-all -translate-x-3 group-hover:translate-x-0" />
                  </div>
                </motion.div>
              ))}
            </div>
          </aside>
        </main>
      </div>

      {/* Atmospheric Footer */}
      <footer className="max-w-7xl mx-auto px-12 py-32 border-t border-white/5 flex flex-col items-center gap-12">
        <div className="w-16 h-px bg-dream-accent/20" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-12 w-full items-start">
          <div className="space-y-4">
            <div className="text-micro">Morpheus</div>
            <p className="text-xs opacity-30 leading-relaxed font-light">
              Navigating the collective unconscious through neural synthesis and archetypal mapping.
            </p>
          </div>
          <div className="flex flex-col items-center gap-6">
            <div className="w-10 h-10 rounded-full border border-white/10 flex items-center justify-center opacity-20">
              <Sparkles size={16} />
            </div>
            <p className="text-[10px] uppercase tracking-[0.6em] opacity-20 text-center">
              Archive &copy; 2026
            </p>
          </div>
          <div className="text-right space-y-4">
            <div className="text-micro">The Oracle</div>
            <p className="text-[10px] font-serif italic opacity-20 tracking-wide leading-relaxed">
              "The dream is the small hidden door in the deepest and most intimate sanctum of the soul."
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
