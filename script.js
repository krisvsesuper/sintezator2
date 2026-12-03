const $ = s => document.querySelector(s);
let audio=null, master=null, analyser=null, wave='sine';
let voices=new Map(), phraseTimers=[], phrasePlaying=false, phraseIndex=0;
const settings={attack:.04,decay:.22,sustain:.62,release:.35,cutoff:5200,resonance:1.2};

function initAudio(){
  if(audio) return;
  audio=new (window.AudioContext||window.webkitAudioContext)();
  master=audio.createGain(); master.gain.value=.2;
  analyser=audio.createAnalyser(); analyser.fftSize=2048;
  master.connect(analyser); analyser.connect(audio.destination);
}

const knobSpecs=[
  ['adsr','attack','ATTACK',.005,1,.04,'s'],
  ['adsr','decay','DECAY',.01,1.5,.22,'s'],
  ['adsr','sustain','SUSTAIN',0,1,.62,'%'],
  ['adsr','release','RELEASE',.02,2,.35,'s'],
  ['filters','cutoff','CUTOFF',120,12000,5200,'Hz'],
  ['filters','resonance','RESONANCE',.1,18,1.2,'Q']
];
knobSpecs.forEach(([group,id,label,min,max,value,unit])=>{
  const wrap=document.createElement('div'); wrap.className='knob-wrap';
  wrap.innerHTML=`<div class="knob"><input type="range" min="${min}" max="${max}" step="${(max-min)/250}" value="${value}" aria-label="${label}"></div>
    <div class="knob-label">${label}</div><div class="knob-value"></div>`;
  const input=wrap.querySelector('input'), dial=wrap.querySelector('.knob');
  function update(){
    const v=Number(input.value); settings[id]=v;
    dial.style.setProperty('--angle',`${-135+(v-min)/(max-min)*270}deg`);
    wrap.querySelector('.knob-value').textContent=(id==='sustain'?(v*100).toFixed(0):v.toFixed(id==='cutoff'?0:2))+unit;
    if(id==='cutoff'||id==='resonance'){
      voices.forEach(voice=>{
        const param=id==='cutoff'?voice.filter.frequency:voice.filter.Q;
        param.setTargetAtTime(v,audio.currentTime,.045);
      });
    }
  }
  input.addEventListener('input',update); update(); $('#'+group).append(wrap);
});

document.querySelectorAll('.wave').forEach(button=>button.addEventListener('click',()=>{
  document.querySelectorAll('.wave').forEach(b=>b.classList.remove('active'));
  button.classList.add('active'); wave=button.dataset.wave;
}));

const noteNames=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const keyboard=$('#keyboard'), whitePositions={}; let whiteCount=0;
for(let n=0;n<24;n++){
  const midi=48+n,name=noteNames[n%12],oct=Math.floor(midi/12)-1;
  if(!name.includes('#')){
    const key=document.createElement('button'); key.type='button';key.className='white-key';
    key.dataset.midi=midi;key.dataset.note=name+oct;key.style.left=(whiteCount*58)+'px';
    keyboard.append(key);whitePositions[n]=whiteCount*58;whiteCount++;
  }
}
keyboard.style.width=(whiteCount*58)+'px';
for(let n=0;n<24;n++){
  const midi=48+n,name=noteNames[n%12];
  if(name.includes('#')){
    const key=document.createElement('button');key.type='button';key.className='black-key';
    key.dataset.midi=midi;key.dataset.note=name+(Math.floor(midi/12)-1);
    key.style.left=(whitePositions[n-1]+58)+'px';keyboard.append(key);
  }
}

// Every played note contains TWO oscillators: a main voice and a lightly detuned layer.
function startNote(midi,element){
  if(voices.has(midi)) return;
  initAudio(); if(audio.state==='suspended') audio.resume();
  const now=audio.currentTime, frequency=440*Math.pow(2,(midi-69)/12);
  const filter=audio.createBiquadFilter();filter.type='lowpass';
  filter.frequency.setValueAtTime(settings.cutoff,now);filter.Q.setValueAtTime(settings.resonance,now);
  const amp=audio.createGain();amp.gain.setValueAtTime(.0001,now);
  amp.gain.exponentialRampToValueAtTime(.42,now+settings.attack);
  amp.gain.exponentialRampToValueAtTime(Math.max(.0001,settings.sustain*.42),now+settings.attack+settings.decay);
  filter.connect(amp);amp.connect(master);
  const oscA=audio.createOscillator(),oscB=audio.createOscillator();
  oscA.type=wave;oscB.type=wave;oscA.frequency.setValueAtTime(frequency,now);
  oscB.frequency.setValueAtTime(frequency,now);oscB.detune.setValueAtTime(7,now);
  const layerA=audio.createGain(),layerB=audio.createGain();layerA.gain.value=.72;layerB.gain.value=.28;
  oscA.connect(layerA);oscB.connect(layerB);layerA.connect(filter);layerB.connect(filter);
  oscA.start(now);oscB.start(now);
  voices.set(midi,{oscA,oscB,amp,filter,element});
  if(element)element.classList.add('active');
  $('#freq').textContent=Math.round(frequency)+' HZ / '+(voices.size)+' VOICE(S)';
  $('#status').innerHTML='SOUND ACTIVE <strong>●</strong> DUAL OSCILLATOR OUTPUT';
}
function stopNote(midi){
  const voice=voices.get(midi);if(!voice||!audio)return;
  const now=audio.currentTime;
  voice.amp.gain.cancelScheduledValues(now);
  voice.amp.gain.setTargetAtTime(.0001,now,Math.max(.015,settings.release/4));
  const stopAt=now+settings.release+.15;
  voice.oscA.stop(stopAt);voice.oscB.stop(stopAt);
  if(voice.element)voice.element.classList.remove('active');
  voices.delete(midi);
  $('#freq').textContent=voices.size?voices.size+' ACTIVE VOICE(S)':'WAITING FOR NOTE';
}
keyboard.querySelectorAll('[data-midi]').forEach(key=>{
  const midi=Number(key.dataset.midi);
  key.addEventListener('pointerdown',e=>{e.preventDefault();key.setPointerCapture(e.pointerId);startNote(midi,key)});
  ['pointerup','pointercancel','lostpointercapture'].forEach(type=>key.addEventListener(type,()=>stopNote(midi)));
});

// Smooth parameter movement: setTargetAtTime creates a gradual filter transition.
function smoothFilterMove(target,duration){
  if(!audio)return;
  const start=audio.currentTime,steps=12;
  for(let i=1;i<=steps;i++){
    const t=i/steps;
    const eased=t*t*(3-2*t); // smoothstep easing curve
    const value=settings.cutoff+(target-settings.cutoff)*eased;
    const timer=setTimeout(()=>{
      if(audio) voices.forEach(v=>v.filter.frequency.setTargetAtTime(value,audio.currentTime,.035));
    },duration*1000*t);
    phraseTimers.push(timer);
  }
}

// Random musical phrase: notes are selected from a pentatonic scale.
function makePhrase(){
  const scale=[0,3,5,7,10,12,15,17,19,22,24];
  const phrase=Array.from({length:12},(_,i)=>({
    midi:60+scale[Math.floor(Math.random()*scale.length)],
    time:i*.34,
    length:.22+Math.random()*.16
  }));
  return phrase;
}
function clearPhrase(){
  phraseTimers.forEach(clearTimeout);phraseTimers=[];phrasePlaying=false;phraseIndex=0;
  $('#progress').style.width='0%';
}
function playPhrase(){
  clearPhrase();initAudio();if(audio.state==='suspended')audio.resume();
  const phrase=makePhrase();phrasePlaying=true;
  $('#status').innerHTML='GENERATIVE PHRASE <strong>●</strong> RANDOM MELODY + FILTER EASING';
  const target=900+Math.random()*4500;
  smoothFilterMove(target,phrase.length*.34*1.1);
  phrase.forEach((item,index)=>{
    const timer=setTimeout(()=>{
      if(!phrasePlaying)return;
      startNote(item.midi,null);
      setTimeout(()=>stopNote(item.midi),item.length*1000);
      phraseIndex=index+1;$('#progress').style.width=(phraseIndex/phrase.length*100)+'%';
    },item.time*1000);
    phraseTimers.push(timer);
  });
  phraseTimers.push(setTimeout(()=>{
    phrasePlaying=false;
    $('#status').innerHTML='PHRASE COMPLETE <strong>●</strong> GENERATE ANOTHER VARIATION';
  },phrase.length*.34*1000+500));
}
$('#play').addEventListener('click',playPhrase);
$('#variation').addEventListener('click',()=>{playPhrase();});
$('#stop').addEventListener('click',()=>{
  clearPhrase();
  [...voices.keys()].forEach(stopNote);
  $('#status').innerHTML='SYSTEM READY <strong>●</strong> PLAY A NOTE OR GENERATE A PHRASE';
});

// Oscilloscope
const canvas=$('#scope'),ctx=canvas.getContext('2d');
function drawScope(){
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=window.devicePixelRatio||1;
  if(canvas.width!==w*dpr||canvas.height!==h*dpr){canvas.width=w*dpr;canvas.height=h*dpr}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
  ctx.strokeStyle='#382448';ctx.lineWidth=1;
  for(let i=1;i<8;i++){ctx.beginPath();ctx.moveTo(w*i/8,0);ctx.lineTo(w*i/8,h);ctx.stroke()}
  for(let i=1;i<4;i++){ctx.beginPath();ctx.moveTo(0,h*i/4);ctx.lineTo(w,h*i/4);ctx.stroke()}
  ctx.beginPath();
  if(analyser){
    const data=new Uint8Array(analyser.fftSize);analyser.getByteTimeDomainData(data);
    data.forEach((v,i)=>{const x=i/data.length*w,y=(v/128-.5)*h*.78+h/2;i?ctx.lineTo(x,y):ctx.moveTo(x,y)});
  }else{
    const t=performance.now()/650;
    for(let x=0;x<w;x++){const y=h/2+Math.sin(x*.045+t)*Math.sin(x*.009+t*.4)*h*.2;x?ctx.lineTo(x,y):ctx.moveTo(x,y)}
  }
  ctx.strokeStyle='#51f6ff';ctx.lineWidth=2;ctx.shadowBlur=13;ctx.shadowColor='#51f6ff';ctx.stroke();ctx.shadowBlur=0;
  requestAnimationFrame(drawScope);
}
drawScope();
