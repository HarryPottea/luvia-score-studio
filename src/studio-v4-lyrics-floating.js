// In-score lyric editing, mounted as a small anchored popover rather than
// requiring the composer to scroll through the long settings inspector.
// All edits flow through the existing immutable MusicXML + undo transaction.
import {readInlineLyric,nextInlineLyricPosition,smartLyricTokens} from './studio-v4-lyrics-inline.js';
import {applyBatchLyrics,planBatchLyrics,readLyricRun} from './studio-v4-lyrics-batch.js';
import {setNoteVerse} from './studio-v4-composer.js';
import {planPlacedLyricShift,shiftPlacedLyrics} from './studio-v4-lyrics-shift.js';

const html=`
  <div class="jwoo-lyric-pop-header">
    <strong id="v4-inline-location">가사 입력</strong>
    <button type="button" id="v4-inline-close" aria-label="가사 편집창 닫기">×</button>
  </div>
  <label for="v4-inline-verse">가사 절</label>
  <select id="v4-inline-verse" aria-label="편집할 가사 절">
    ${Array.from({length:12},(_,i)=>'<option value="'+(i+1)+'">'+(i+1)+'절</option>').join('')}
  </select>
  <div class="jwoo-lyric-phrase">
    <label for="v4-inline-phrase">연속 가사 · 선택 음표부터</label>
    <textarea id="v4-inline-phrase" rows="4" maxlength="20000" placeholder="문장처럼 입력하세요. 한글은 음절별로 다음 음표에 배치됩니다."></textarea>
    <p id="v4-inline-phrase-preview" class="jwoo-lyric-preview" aria-live="polite"></p>
    <div class="jwoo-lyric-actions">
      <button type="button" id="v4-inline-phrase-apply" class="primary">연속 가사 한 번에 적용</button>
      <button type="button" id="v4-inline-shift-right">현재부터 한 음 뒤로 →</button>
    </div>
    <p class="jwoo-lyric-hint">한글은 음절별로 배치합니다. _ 는 앞 음절을 길게 잇습니다. ⌘/Ctrl+Enter로 적용하며, 문장 전체를 한 번만 저장·조판합니다.</p>
  </div>
  <details class="jwoo-lyric-advanced"><summary>한 음표만 세밀하게 편집</summary>
    <label for="v4-inline-input">현재 음표의 가사</label>
    <textarea id="v4-inline-input" rows="2" maxlength="20000" placeholder="한 음표의 가사를 입력하세요"></textarea>
    <p id="v4-inline-preview" class="jwoo-lyric-preview" aria-live="polite">텍스트를 입력하세요.</p>
    <div class="jwoo-lyric-actions">
      <button type="button" id="v4-inline-next" class="primary">저장 · 다음 음표 ↵</button>
      <button type="button" id="v4-inline-save">이 음표만 저장</button>
      <button type="button" id="v4-inline-auto">문장 자동 배치</button>
      <button type="button" id="v4-inline-delete" class="subtle">현재 가사 삭제</button>
    </div>
    <label class="jwoo-lyric-overwrite"><input type="checkbox" id="v4-inline-overwrite" /> 기존 가사 덮어쓰기 허용 (자동 배치)</label>
  </details>
  <p id="v4-inline-status" class="jwoo-lyric-status" role="status" aria-live="polite">문장을 입력하고 ⌘/Ctrl+Enter로 적용 · Esc: 닫기</p>
`;

const same=(a,b)=>a&&b&&a.partId===b.partId&&a.measureIndex===b.measureIndex&&a.eventIndex===b.eventIndex;
function formatSyllables(text){
  const tokens=smartLyricTokens(text);
  const shown=tokens.slice(0,18).map(t=>t.kind==='extension'?'_':t.text);
  return {tokens,label:shown.join(' · ')+(tokens.length>18?' · …':'')};
}
export function mountInlineLyricEditor({state,v3,commit,setMessage,
  lyricVerseInput,getNoteRect}){
  const button=document.createElement('button');
  button.id='v4-lyric-mode-button';button.type='button';
  button.className='jwoo-lyric-mode-button';
  button.setAttribute('aria-pressed','false');
  button.textContent='가사 입력 모드';
  button.title='켜면 악보의 음표를 클릭해서 가사를 입력합니다. 꺼져도 음표를 더블클릭할 수 있습니다.';
  const toolbar=document.querySelector('.preview-toolbar');
  toolbar?.appendChild(button);
  const help=document.createElement('p');
  help.className='v4-tiny jwoo-lyric-helper';
  help.textContent='악보 위 음표를 더블클릭하면 가사를 직접 수정할 수 있습니다. 악보 미리보기의 ‘가사 입력 모드’를 켜면 한 번 클릭으로 열립니다. 문장을 입력하면 한국어 음절을 자동으로 나눠 배치할 수도 있습니다.';
  document.getElementById('v4-lyric-text')?.insertAdjacentElement('beforebegin',help);
  const editSelection=document.createElement('button');
  editSelection.type='button';editSelection.id='v4-inline-selected';
  editSelection.className='jwoo-lyric-selected';
  editSelection.textContent='선택 음표의 가사 바로 편집';
  editSelection.title='음표를 선택한 뒤 누르면 악보 옆에서 가사를 입력합니다. 연결되지 않은 음표는 보호됩니다.';
  help.insertAdjacentElement('afterend',editSelection);
  const editor=document.createElement('section');
  editor.id='v4-inline-lyric-editor';
  editor.className='jwoo-lyric-popover';
  editor.setAttribute('role','dialog');
  editor.setAttribute('aria-label','악보 위 가사 직접 편집');
  editor.hidden=true;editor.innerHTML=html;
  document.body.appendChild(editor);
  const $=id=>document.getElementById(id);
  let openAt=null,busy=false,mode=false,openedDoc=null,lastRect=null,runCount=0;
  const field=$('v4-inline-input'),verse=$('v4-inline-verse');
  const status=$('v4-inline-status'),where=$('v4-inline-location');
  const submitButtons=['v4-inline-next','v4-inline-save','v4-inline-auto','v4-inline-delete',
    'v4-inline-phrase-apply','v4-inline-shift-right'];
  function enabled(){
    return !!state.doc&&!state.showBaseline;
  }
  function updateButton(){
    button.disabled=!enabled();
    editSelection.disabled=!enabled();
    if(!enabled())mode=false;
    button.classList.toggle('is-active',mode);
    button.setAttribute('aria-pressed',String(mode));
    button.textContent=mode?'가사 입력 중 · ON':'가사 입력 모드';
  }
  function close(){
    if(busy)return;
    editor.hidden=true;openAt=null;openedDoc=null;lastRect=null;
  }
  function locate(rect){
    if(!rect)return;
    lastRect=rect;
    editor.hidden=false;
    const width=Math.min(window.innerWidth>640?480:350,Math.max(260,window.innerWidth-24));
    editor.style.width=width+'px';
    const preferred=window.innerWidth>900&&rect.left>width+24?
      rect.left-width-12:(rect.left||12);
    const left=Math.max(12,Math.min(window.innerWidth-width-12,preferred));
    editor.style.left=left+'px';
    // Keep file/export controls accessible even when the advanced lyric panel is tall.
    const toolbarBottom=document.querySelector('.preview-toolbar')?.getBoundingClientRect().bottom||0;
    const topLimit=Math.min(window.innerHeight-80,Math.max(8,toolbarBottom+8));
    editor.style.maxHeight=Math.max(72,window.innerHeight-topLimit-8)+'px';
    editor.style.overflowY='auto';
    const height=editor.getBoundingClientRect().height;
    const below=(rect.bottom??window.innerHeight/2)+8;
    const above=(rect.top??window.innerHeight/2)-height-8;
    editor.style.top=Math.max(topLimit,Math.min(window.innerHeight-height-8,
      below+height<window.innerHeight-12?below:above))+'px';
  }
  function showStatus(message,isError=false){
    status.textContent=message;status.classList.toggle('is-error',isError);
  }
  function readCurrent(){
    if(!openAt||!enabled())throw new Error('현재 편집할 음표가 없습니다.');
    return readInlineLyric(state.doc,openAt,{verse:Number(verse.value)});
  }
  function refreshLocation(){
    const info=readCurrent();
    where.textContent=(info.measureIndex+1)+'마디 · '+(info.eventIndex+1)+'번째 음표 · '+
      info.voice+'성부 / '+info.staff+'보표';
    field.value=info.text;
    const run=readLyricRun(state.doc,openAt,{verse:Number(verse.value)});
    runCount=run.count;
    $('v4-inline-phrase').value=run.text;
    updatePhrasePreview();
    $('v4-inline-shift-right').disabled=!info.exists;
    $('v4-inline-delete').disabled=!info.exists;
    $('v4-inline-overwrite').checked=false;
    updatePreview();
    showStatus(info.exists?
      '연속 가사를 불러왔습니다. 문장 전체를 수정하거나 한 음 뒤로 밀 수 있습니다.':
      '문장을 입력하고 ⌘/Ctrl+Enter로 한 번에 적용하세요.');
  }
  function updatePhrasePreview(){
    const value=$('v4-inline-phrase').value;
    try{
      const tokens=smartLyricTokens(value);
      $('v4-inline-phrase-preview').textContent=tokens.length+'개 음표에 배치'+
        (runCount?' · 기존 연속 가사 '+runCount+'개 교체':'');
      $('v4-inline-phrase-apply').disabled=!tokens.length;
    }catch(error){
      $('v4-inline-phrase-preview').textContent='입력 확인: '+error.message;
      $('v4-inline-phrase-apply').disabled=true;
    }
  }
  function updatePreview(){
    let preview;
    try{
      const {tokens,label}=formatSyllables(field.value);
      preview=tokens.length?
        tokens.length===1?'음절 1개 · '+label:
          tokens.length+'개 위치로 스마트 배치 · '+label:
        '음절 또는 문장을 입력하세요.';
      $('v4-inline-auto').disabled=!tokens.length;
      $('v4-inline-next').disabled=!tokens.length;
      $('v4-inline-save').disabled=!field.value.trim();
    }catch(error){
      preview='입력 확인: '+error.message;
      $('v4-inline-auto').disabled=true;$('v4-inline-next').disabled=true;
      $('v4-inline-save').disabled=true;
    }
    $('v4-inline-preview').textContent=preview;
  }
  function open(position,rect){
    if(busy||!enabled())return false;
    try{
      const requested=Number(lyricVerseInput?.value)||1;
      verse.value=String(requested);
      const info=readInlineLyric(state.doc,position,{verse:requested});
      openAt={partId:info.partId,measureIndex:info.measureIndex,eventIndex:info.eventIndex};
      openedDoc=state.doc;
      editor.hidden=false;
      refreshLocation();
      locate(rect||getNoteRect?.(openAt)||{left:window.innerWidth/2-140,
        bottom:Math.min(window.innerHeight*.4,200)});
      $('v4-inline-phrase').focus();
      return true;
    }catch(error){
      showStatus('가사 편집 불가: '+error.message,true);
      setMessage('가사 직접 편집 불가: '+error.message,true);
      return false;
    }
  }
  async function change(kind){
    if(busy||!openAt||!enabled())return;
    const current={...openAt},textValue=field.value;
    const currentVerse=Number(verse.value);
    let info,next=null,transform,label;
    try{
      info=readCurrent();
      if(kind==='shift-right'){
        planPlacedLyricShift(state.doc,{...current,verse:currentVerse,direction:'right'});
        next=nextInlineLyricPosition(state.doc,current,{verse:currentVerse});
        transform=doc=>shiftPlacedLyrics(doc,{...current,verse:currentVerse,direction:'right'});
        label='가사 한 음표 밀기';
      }else if(kind==='phrase'){
        const phrase=$('v4-inline-phrase').value;
        const run=readLyricRun(state.doc,current,{verse:currentVerse});
        const plan=planBatchLyrics(state.doc,{...current,verse:currentVerse,text:phrase,
          overwrite:run.count>0});
        showStatus(plan.tokens+'개 음절을 한 번에 저장 중…');
        transform=doc=>applyBatchLyrics(doc,{...current,verse:currentVerse,text:phrase,
          overwrite:run.count>0,replaceExistingRun:true});
        label='연속 가사 편집';
      }else if(kind==='delete'){
        if(!info.exists){showStatus('삭제할 가사가 없습니다.',true);return;}
        transform=doc=>setNoteVerse(doc,{...current,verse:currentVerse,mode:'remove'});
        label='악보 위 가사 삭제';
      }else if(kind==='auto'){
        const plan=planBatchLyrics(state.doc,{...current,verse:currentVerse,
          text:textValue,overwrite:$('v4-inline-overwrite').checked});
        showStatus(plan.tokens+'개 가사 위치 확인 · 기존 '+plan.occupied+'개 덮어쓰기'+
          ' · 편집 결과 저장 중…');
        transform=doc=>applyBatchLyrics(doc,{...current,verse:currentVerse,
          text:textValue,overwrite:$('v4-inline-overwrite').checked});
        label='악보 위 스마트 문장 가사 배치';
      }else{
        if(!textValue.trim())throw new Error('한 음절을 입력하거나 삭제 버튼을 이용해 주세요.');
        if([...textValue].length>100)
          throw new Error('한 음표에 입력할 가사는 100자 이하여야 합니다. 긴 문장은 자동 배치를 사용해 주세요.');
        if(kind==='next')next=nextInlineLyricPosition(state.doc,current,{verse:currentVerse});
        transform=doc=>setNoteVerse(doc,{...current,verse:currentVerse,text:textValue,
          syllabic:info.syllabic,extend:info.extend,mode:'set'});
        label='악보 위 가사 직접 수정';
      }
    }catch(error){showStatus('적용 불가: '+error.message,true);return;}
    busy=true;
    for(const id of submitButtons)$(id).disabled=true;
    const before=state.doc;
    try{
      await commit(transform,label);
      if(state.doc===before){
        showStatus('변경되지 않았습니다. 악보 편집 메시지를 확인해 주세요.',true);
        return;
      }
      openedDoc=state.doc;
      if((kind==='next'||kind==='shift-right')&&next){
        v3.select(next);
        openAt=next;
        refreshLocation();
        locate(getNoteRect?.(next)||lastRect);
        field.focus();
      }else if(kind==='next'||kind==='shift-right'){
        showStatus('저장 완료 · 선택 성부의 마지막 가사 음표입니다.');
        field.select();
      }else{
        editor.hidden=true;openAt=null;openedDoc=null;lastRect=null;
      }
    }catch(error){showStatus('저장 실패: '+error.message,true);}
    finally{
      busy=false;
      if(openAt){
        updatePreview();
        updatePhrasePreview();
        try{
          const hasLyric=readCurrent().exists;
          $('v4-inline-delete').disabled=!hasLyric;
          $('v4-inline-shift-right').disabled=!hasLyric;
        }catch{}
      }
    }
  }
  button.addEventListener('click',()=>{
    if(!enabled())return;
    mode=!mode;updateButton();
    if(!mode)close();
    else showStatus('악보 위 음표를 누르면 가사 입력창이 열립니다.');
  });
  editSelection.addEventListener('click',()=>{
    const position=v3.getSelection();
    open(position,getNoteRect?.(position));
  });
  $('v4-inline-close').addEventListener('click',close);
  verse.addEventListener('change',()=>{
    if(lyricVerseInput)lyricVerseInput.value=verse.value;
    try{refreshLocation();field.focus();}catch(error){showStatus(error.message,true);}
  });
  field.addEventListener('input',updatePreview);
  $('v4-inline-phrase').addEventListener('input',updatePhrasePreview);
  $('v4-inline-phrase').addEventListener('keydown',event=>{
    if(event.isComposing||event.key!=='Enter'||!(event.ctrlKey||event.metaKey))return;
    event.preventDefault();void change('phrase');
  });
  field.addEventListener('keydown',event=>{
    if(event.isComposing||event.key!=='Enter')return;
    event.preventDefault();
    void change(event.ctrlKey||event.metaKey?'auto':'next');
  });
  editor.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
  });
  $('v4-inline-next').addEventListener('click',()=>void change('next'));
  $('v4-inline-save').addEventListener('click',()=>void change('save'));
  $('v4-inline-auto').addEventListener('click',()=>void change('auto'));
  $('v4-inline-delete').addEventListener('click',()=>void change('delete'));
  $('v4-inline-phrase-apply').addEventListener('click',()=>void change('phrase'));
  $('v4-inline-shift-right').addEventListener('click',()=>void change('shift-right'));
  // The selection object is populated from the source-verified OSMD notehead.
  // No guessing is made from the SVG's linear child order.
  updateButton();
  return {
    isMode:()=>mode&&enabled(),
    openFromScore:(position,element)=>open(position,element?.getBoundingClientRect?.()),
    close,
    onLoaded:()=>{close();mode=false;updateButton();},
    onSelectionChange:position=>{
      if(!busy&&!editor.hidden&&openAt&&!same(openAt,position))close();
    },
    onRendered:()=>{
      updateButton();
      if(!busy&&!editor.hidden&&(!enabled()||state.doc!==openedDoc))close();
    },
  };
}
