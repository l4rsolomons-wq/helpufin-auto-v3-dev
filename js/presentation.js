/* Shared, presentation-only enhancements for dynamically rendered UI. This
   module does not call APIs, change routes, or mutate application state. */

const decoratedIcons = new WeakSet();

function decorateIcons(root){
  if(!(root instanceof Element)) return;
  if(root.matches('.material-symbols-outlined')) hideIcon(root);
  root.querySelectorAll('.material-symbols-outlined').forEach(hideIcon);
}

function hideIcon(icon){
  if(decoratedIcons.has(icon)) return;
  decoratedIcons.add(icon);
  if(!icon.hasAttribute('aria-label') && !icon.hasAttribute('aria-labelledby')){
    icon.setAttribute('aria-hidden', 'true');
  }
}

export function initPresentation(){
  const skip = document.querySelector('.hufa-skip-link');
  const main = document.getElementById('app');
  if(skip && main){
    skip.addEventListener('click', (event)=>{
      event.preventDefault();
      main.focus({preventScroll:true});
      main.scrollIntoView({block:'start'});
    });
  }

  const roots = ['navbar','app','footer','modal'].map(id=>document.getElementById(id)).filter(Boolean);
  roots.forEach(decorateIcons);
  const observer = new MutationObserver((records)=>{
    records.forEach(record=>record.addedNodes.forEach(decorateIcons));
  });
  roots.forEach(root=>observer.observe(root,{childList:true,subtree:true}));
}
