#!/usr/bin/env python3
"""Nightfall Ward 7 proof V2 builder — Midnight Horror Studios.
Free/local only: Piper Hindi neural TTS (3 voices), numpy-synthesized BGM/SFX,
AI-generated scene stills with Ken Burns motion, ffmpeg mix/render.
"""
import json, math, os, subprocess, sys, wave
import numpy as np

BASE = os.path.expanduser("~/workspace/stph/proof-v2")
SCENES = os.path.join(BASE, "scenes"); AUDIO = os.path.join(BASE, "audio")
VOICES = os.path.join(BASE, "voices"); PY = os.path.join(BASE, "venv/bin/python")
SR = 48000

LINES = [
 # speaker, scene, gap_after, text
 ("narrator","scene01_exterior",0.9,"शहर के सबसे पुराने अस्पताल में एक वार्ड है, जो पिछले बीस साल से बंद है। वार्ड नंबर सात।"),
 ("narrator","scene02_corridor",0.8,"कहते हैं, वहाँ आखिरी मरीज़ की मौत के बाद, हर रात ठीक बारह बजे, बेड नंबर सात पर कोई करवट बदलता है।"),
 ("meera","scene05_nurse",0.6,"रमेश भैया... आपने सुना? वार्ड सात के अंदर से घंटी बजी है।"),
 ("ramesh","scene03_warddoor",0.9,"मैडम, उस वार्ड में कोई नहीं है। ताला तो बीस साल से बंद है... और घंटी की तार भी कटी हुई है।"),
 ("narrator","scene03_warddoor",0.8,"लेकिन उस रात, ताला खुला मिला। और अंदर, बेड नंबर सात पर, चादर में किसी के लेटने का निशान था।"),
 ("meera","scene04_emptybed",0.7,"ये... ये चादर तो अभी भी गरम है। रमेश भैया, यहाँ कोई था... अभी-अभी।"),
 ("ramesh","scene06_monitor",0.6,"मैडम, पीछे हटिए! मॉनिटर देखिए... बिना मरीज़ के, दिल की धड़कन चल रही है!"),
 ("narrator","scene06_monitor",0.8,"धड़कन तेज़ होती गई। साठ... अस्सी... एक सौ बीस। जैसे कोई बिस्तर से उठकर, उनकी तरफ बढ़ रहा हो।"),
 ("meera","scene07_shadow",0.5,"कौन है वहाँ? जवाब दो! ...रमेश भैया, वो परछाईं... वो हमारी तरफ देख रही है।"),
 ("ramesh","scene02_corridor",1.2,"भागो मैडम! दरवाज़ा बंद होने वाला है!"),
 ("narrator","scene08_file",0.8,"सुबह जब वार्ड खोला गया, तो बेड नंबर सात खाली था। लेकिन मरीज़ की फाइल में एक नया नाम जुड़ चुका था।"),
 ("narrator","scene08_file",1.0,"मीरा शर्मा। भर्ती की तारीख... आज की। और छुट्टी की जगह लिखा था — कभी नहीं।"),
 ("narrator","scene01_exterior",0.0,"नाइटफॉल वार्ड सात। पूरी कहानी, जल्द ही। सिर्फ़ मिडनाइट हॉरर स्टूडियोज़ पर।"),
]
SPEAKER_LABEL = {"narrator":"", "meera":"मीरा: ", "ramesh":"रमेश: "}
VOICE_MODEL = {"narrator":"rohan","meera":"priyamvada","ramesh":"pratham"}
LENGTH_SCALE = {"narrator":"1.18","meera":"1.06","ramesh":"0.98"}
VOICE_FX = {
 "narrator":"rubberband=pitch=0.84:tempo=0.96,bass=g=6:f=110,aecho=0.85:0.55:90:0.22,acompressor=threshold=-18dB:ratio=3",
 "meera":"rubberband=pitch=1.03,aecho=0.9:0.6:55:0.14,acompressor=threshold=-18dB:ratio=2.5",
 "ramesh":"rubberband=pitch=0.94:tempo=1.02,aecho=0.9:0.6:55:0.14,acompressor=threshold=-18dB:ratio=2.5",
}
INTRO, OUTRO = 4.5, 5.0

def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        print("FAILED:", " ".join(map(str,cmd))[:300]); print(r.stderr[-2000:]); sys.exit(1)
    return r

def dur(path):
    return float(run(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",path]).stdout.strip())

# ---------- 1. Voices ----------
os.makedirs(AUDIO, exist_ok=True)
line_files, line_durs = [], []
for i,(sp,scene,gap,text) in enumerate(LINES):
    raw = f"{AUDIO}/line{i:02d}_raw.wav"; proc = f"{AUDIO}/line{i:02d}.wav"
    if not os.path.exists(raw):
        run([PY,"-m","piper","-m",f"{VOICES}/hi_IN-{VOICE_MODEL[sp]}-medium.onnx",
             "--length-scale",LENGTH_SCALE[sp],"-f",raw], input=text)
    run(["ffmpeg","-y","-v","error","-i",raw,"-af",
         f"aresample={SR},highpass=f=70,{VOICE_FX[sp]},loudnorm=I=-16:TP=-2,apad=pad_dur=0.15",
         "-ar",str(SR),"-ac","2",proc])
    line_files.append(proc); line_durs.append(dur(proc))
    print(f"line {i} {sp}: {line_durs[-1]:.2f}s")

starts, t = [], INTRO
for i,(sp,scene,gap,text) in enumerate(LINES):
    starts.append(t); t += line_durs[i] + gap
TOTAL = t + OUTRO
print(f"TOTAL {TOTAL:.1f}s")

# ---------- 2. BGM + SFX synthesis (numpy) ----------
rng = np.random.default_rng(7)
N = int(TOTAL*SR); tt = np.arange(N)/SR
def lp(x, a):  # one-pole lowpass
    y = np.empty_like(x); acc = 0.0
    # vectorized approx via cumulative filter using scipy-free recursion in blocks
    from numpy import convolve
    k = int(a); 
    if k > 1: y = convolve(x, np.ones(k)/k, mode='same')
    else: y = x
    return y
def env(n, a=0.05, r=0.3):
    e = np.ones(n); ai, ri = int(a*SR), int(r*SR)
    if ai: e[:ai] = np.linspace(0,1,ai)
    if ri: e[-ri:] *= np.linspace(1,0,ri)
    return e

# BGM: D-minor dark pad, chord changes, sub drone, dissonant swell
chords = [(73.42,110.0,146.83,174.61),(58.27,87.31,116.54,146.83),
          (49.0,73.42,98.0,146.83),(55.0,82.41,110.0,164.81)]  # Dm Bb Gm A
bgm = np.zeros(N)
seg = TOTAL/8
for s in range(8):
    i0,i1 = int(s*seg*SR), int(min(TOTAL,(s+1)*seg+2)*SR)
    ts = tt[i0:i1]-s*seg; e = env(i1-i0, 2.0, 2.5)
    for f in chords[s%4]:
        for det in (0.998,1.002):
            bgm[i0:i1] += 0.065*np.sin(2*np.pi*f*det*ts + 0.3*np.sin(2*np.pi*0.07*ts))*e
    bgm[i0:i1] += 0.14*np.sin(2*np.pi*36.71*ts)*e          # sub D
    bgm[i0:i1] += 0.012*np.sin(2*np.pi*622.25*ts)*e*np.sin(np.pi*np.clip(ts/seg,0,1))**2  # Eb dissonance swell
bgm *= (0.85 + 0.15*np.sin(2*np.pi*0.05*tt))
bgm = lp(bgm, 24)

sfx = np.zeros(N)
def add(sig, at, gain=1.0, pan=0.0):
    i0 = int(at*SR); i1 = min(N, i0+len(sig))
    if i0 < N: sfx[i0:i1] += sig[:i1-i0]*gain
def noise(d): return rng.standard_normal(int(d*SR))
# rain bed (whole film, quiet)
rain = lp(noise(TOTAL), 90); rain /= (np.max(np.abs(rain))+1e-9)
sfx += rain*0.035
# thunder
for at,g in [(0.4,0.5),(starts[8]-0.3,0.65)]:
    th = lp(noise(3.5), 220); th *= env(len(th),0.02,3.0)**1.5
    add(th/np.max(np.abs(th)), at, g)
# ward bell before Meera line 3
for k in range(3):
    bt = np.arange(int(1.6*SR))/SR
    bell = (np.sin(2*np.pi*1568*bt)+0.6*np.sin(2*np.pi*2093*bt)+0.3*np.sin(2*np.pi*2637*bt))*np.exp(-bt*3.2)
    add(bell, starts[2]-1.4+k*0.55, 0.16)
# tube-light buzz in corridor segments
for li in (1,9):
    d = line_durs[li]+1.5; bt = np.arange(int(d*SR))/SR
    buzz = sum(np.sin(2*np.pi*100*h*bt)/h for h in (1,2,3,5))*0.012
    buzz *= (rng.random(len(bt))>0.06)
    add(buzz, starts[li]-0.5, 1.0)
# door creak at line 5
ct = np.arange(int(2.2*SR))/SR
creak_f = 320+260*np.sin(2*np.pi*0.45*ct)+40*np.sin(2*np.pi*7*ct)
creak = np.sin(2*np.pi*np.cumsum(creak_f)/SR)*env(len(ct),0.3,0.8)
add(lp(creak,30), starts[4]-0.6, 0.10)
# monitor beeps accelerating lines 7-9, then flatline after slam
beat_t = starts[6]-0.4; bpm = 62
while beat_t < starts[9]+line_durs[9]:
    bt = np.arange(int(0.14*SR))/SR
    beep = np.sin(2*np.pi*1046*bt)*env(len(bt),0.005,0.09)
    add(beep, beat_t, 0.13)
    # heartbeat thump under beeps from line 8
    if beat_t > starts[7]:
        ht = np.arange(int(0.35*SR))/SR
        thump = np.sin(2*np.pi*52*ht)*np.exp(-ht*16)+0.7*np.sin(2*np.pi*48*(ht-0.16))*np.exp(-np.maximum(ht-0.16,0)*16)*(ht>0.16)
        add(thump, beat_t, 0.55)
    beat_t += 60.0/bpm; bpm = min(bpm+7, 132)
# whisper under Meera line 9
wt = noise(line_durs[8]+0.6); wt = lp(wt,12)-lp(wt,120)
wt *= (0.5+0.5*np.sin(2*np.pi*2.7*np.arange(len(wt))/SR))**2 * env(len(wt),0.4,0.6)
add(wt/np.max(np.abs(wt)), starts[8]-0.3, 0.10)
# footsteps lines 9-10
for k in range(7):
    ft = np.arange(int(0.18*SR))/SR
    step = lp(noise(0.18),60)*np.exp(-ft*22)
    add(step/np.max(np.abs(step)), starts[8]+0.8+k*0.52, 0.20)
# jump-scare sting at shadow line start
st = np.arange(int(2.4*SR))/SR
sting = sum(np.sin(2*np.pi*f*st) for f in (587.33,622.25,880,932.33,1174.66))*env(len(st),0.01,2.2)
add(lp(sting,8), starts[8]-0.05, 0.16)
# door slam + flatline after line 10
slam_at = starts[9]+line_durs[9]+0.25
sl = lp(noise(0.7),40)*env(int(0.7*SR),0.002,0.6)
add(sl/np.max(np.abs(sl)), slam_at, 0.85)
ft2 = np.arange(int(2.6*SR))/SR
add(np.sin(2*np.pi*1046*ft2)*env(len(ft2),0.01,0.8), slam_at+0.35, 0.10)
# final deep boom on twist line 12 end
bt3 = np.arange(int(3.0*SR))/SR
add(np.sin(2*np.pi*36.71*bt3)*env(len(bt3),0.01,2.6), starts[11]+line_durs[11]-0.4, 0.5)

# epic score hits + whooshes on every cut (reference: score-forward)
for ci,at in enumerate([0.05]+starts):
    ht = np.arange(int(1.8*SR))/SR
    hit = (np.sin(2*np.pi*36.71*ht)+0.6*np.sin(2*np.pi*73.42*ht))*env(len(ht),0.004,1.6)
    add(hit, at, 0.34 if ci%3==0 else 0.20)
    wt2 = lp(noise(0.7),18); wt2 *= np.sin(np.pi*np.arange(len(wt2))/len(wt2))**2
    add(wt2/np.max(np.abs(wt2)), max(at-0.35,0), 0.07)
def write_wav(path, mono):
    stereo = np.stack([mono, mono*0.96], axis=1)
    stereo = np.clip(stereo, -0.98, 0.98)
    with wave.open(path,"wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((stereo*32767).astype(np.int16).tobytes())
write_wav(f"{AUDIO}/bgm.wav", bgm*0.9)
write_wav(f"{AUDIO}/sfx.wav", sfx)
print("bgm/sfx synthesized")

# voice bus: place lines at starts
inputs, fc = [], []
for i,f in enumerate(line_files):
    inputs += ["-i", f]
    fc.append(f"[{i}:a]adelay={int(starts[i]*1000)}|{int(starts[i]*1000)}[v{i}]")
fc.append("".join(f"[v{i}]" for i in range(len(LINES))) +
          f"amix=inputs={len(LINES)}:normalize=0,apad=whole_dur={TOTAL:.2f}[voice]")
run(["ffmpeg","-y","-v","error",*inputs,"-filter_complex",";".join(fc),
     "-map","[voice]","-ar",str(SR),"-ac","2",f"{AUDIO}/voice_bus.wav"])

# mix: BGM ducked under voice via sidechain, + SFX, loudnorm
run(["ffmpeg","-y","-v","error","-i",f"{AUDIO}/voice_bus.wav","-i",f"{AUDIO}/bgm.wav","-i",f"{AUDIO}/sfx.wav",
 "-filter_complex",
 "[1:a]volume=0.8[bg];[0:a]asplit=2[vm][sc];[bg][sc]sidechaincompress=threshold=0.02:ratio=8:attack=80:release=700[duck];"
 "[vm][duck][2:a]amix=inputs=3:normalize=0,alimiter=limit=0.95,loudnorm=I=-14:TP=-1.5:LRA=11[mix]",
 "-map","[mix]","-t",f"{TOTAL:.2f}","-ar",str(SR),"-ac","2",f"{AUDIO}/final_mix.wav"])
print("audio mix done")

# ---------- 3. Subtitles (ASS, Devanagari) ----------
def ts(x):
    h=int(x//3600); m=int(x%3600//60); s=x%60
    return f"{h}:{m:02d}:{s:05.2f}"
ass = ["[Script Info]","ScriptType: v4.00+","PlayResX: 1600","PlayResY: 900","",
 "[V4+ Styles]",
 "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
 "Style: Sub,Noto Sans Devanagari,54,&H00FFFFFF,&H000000FF,&H00000000,&H96000000,-1,0,0,0,100,100,0,0,1,3,1,2,140,140,64,1",
 "Style: Title,Noto Sans Devanagari,88,&H00E8E0C8,&H000000FF,&H00000000,&H96000000,-1,0,0,0,100,100,0,0,1,2,2,5,60,60,60,1",
 "Style: Brand,Noto Sans Devanagari,44,&H00B8C8D8,&H000000FF,&H00000000,&H96000000,0,0,0,0,100,100,10,0,1,2,1,5,60,60,60,1","",
 "[Events]","Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
 f"Dialogue: 0,{ts(0.4)},{ts(INTRO-0.3)},Brand,,0,0,0,,MIDNIGHT HORROR STUDIOS",
 f"Dialogue: 0,{ts(1.1)},{ts(INTRO-0.3)},Title,,0,0,120,,नाइटफॉल वार्ड 7",
 f"Dialogue: 0,{ts(TOTAL-OUTRO+0.4)},{ts(TOTAL-0.4)},Title,,0,0,60,,नाइटफॉल वार्ड 7",
 f"Dialogue: 0,{ts(TOTAL-OUTRO+1.2)},{ts(TOTAL-0.4)},Brand,,0,0,-140,,MIDNIGHT HORROR STUDIOS"]
for i,(sp,scene,gap,text) in enumerate(LINES):
    ass.append(f"Dialogue: 0,{ts(starts[i]+0.05)},{ts(starts[i]+line_durs[i])},Sub,,0,0,0,,{SPEAKER_LABEL[sp]}{text}")
open(f"{BASE}/subs.ass","w").write("\n".join(ass))

# ---------- 4. Video segments (Ken Burns) ----------
segments = [( "scene01_exterior", INTRO, "in", 0.45)]
for i,(sp,scene,gap,text) in enumerate(LINES):
    segments.append((scene, line_durs[i]+gap, "in" if i%2==0 else "out", 0.0))
segments.append(("scene03_warddoor", OUTRO, "out", 0.55))
seg_files = []
for i,(scene,d,mode,dark) in enumerate(segments):
    out = f"{BASE}/seg{i:02d}.mp4"; frames = int(d*30)
    z = f"min(zoom+{0.10/frames:.6f},1.12)" if mode=="in" else f"if(eq(on,1),1.12,max(zoom-{0.10/frames:.6f},1.02))"
    pan = f"iw/2-(iw/zoom/2)+sin(on/{frames}*3.14159)*40" if i%2==0 else f"iw/2-(iw/zoom/2)-sin(on/{frames}*3.14159)*40"
    flick = ",eq=brightness='0.05*sin(2*PI*t*11)+0.04*sin(2*PI*t*23+1)':eval=frame" if scene in ("scene02_corridor","scene07_shadow","scene06_monitor") else ""
    vf = (f"scale=2133:1200,zoompan=z='{z}':x='{pan}':y='ih/2-(ih/zoom/2)+cos(on/{frames}*3.14159)*18'"
          f":d={frames}:s=1600x900:fps=30,eq=contrast=1.08:saturation=0.9:brightness={-dark}{flick},"
          f"vignette=PI/4.2,noise=alls=4:allf=t,fade=t=in:st=0:d=0.4,fade=t=out:st={d-0.4:.2f}:d=0.4,format=yuv420p")
    if os.path.exists(out): seg_files.append(out); continue
    run(["ffmpeg","-y","-v","error","-loop","1","-i",f"{SCENES}/{scene}.webp",
         "-vf",vf,"-t",f"{d:.2f}","-c:v","libx264","-preset","veryfast","-crf","21",out])
    seg_files.append(out); print(f"seg {i} {scene} {d:.1f}s")
open(f"{BASE}/concat.txt","w").write("\n".join(f"file '{f}'" for f in seg_files))
run(["ffmpeg","-y","-v","error","-f","concat","-safe","0","-i",f"{BASE}/concat.txt",
     "-i",f"{AUDIO}/final_mix.wav","-vf",f"ass={BASE}/subs.ass",
     "-map","0:v","-map","1:a","-c:v","libx264","-preset","veryfast","-crf","22",
     "-c:a","aac","-b:a","192k","-shortest","-movflags","+faststart",
     "-metadata","title=Nightfall Ward 7 - Midnight Horror Studios (Proof V2)",
     f"{BASE}/nightfall-ward-7-proof-v2.mp4"])
meta = {"total_s": round(TOTAL,2), "starts": [round(s,2) for s in starts],
        "line_durs": [round(d,2) for d in line_durs]}
json.dump(meta, open(f"{BASE}/timeline.json","w"), indent=1)
print("RENDERED", TOTAL)
