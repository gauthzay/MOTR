(() => {
  const normalize = value => String(value || '').toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const matches = (item, filter, search='') => {
    const text = normalize(item.textContent);
    const category = normalize(item.dataset.category || '');
    const wanted = normalize(filter);
    return (!search || text.includes(normalize(search))) && (filter === 'all' || text.includes(wanted) || category.includes(wanted));
  };
  const apply = scope => {
    const root = document.querySelector(`[data-filter-scope="${scope}"]`); if (!root) return;
    const filter = root.dataset.activeFilter || 'all';
    const search = scope === 'groups' ? document.querySelector('#groups-search-input')?.value || '' : scope === 'feed' ? document.querySelector('#posts-search')?.value || '' : '';
    const selector = scope === 'feed' ? '#feed .post' : '#group-list .group';
    const items=[...document.querySelectorAll(selector)]; items.forEach(item => { item.hidden = !matches(item, filter, search); });
    const empty=document.querySelector(scope==='feed'?'#feed-empty':'#group-list .empty-state'); if(empty) empty.hidden=items.some(item=>!item.hidden);
    root.querySelectorAll('.filter-chip').forEach(button => button.classList.toggle('active', button.dataset.filter === filter));
  };
  document.querySelectorAll('.content-filters').forEach(root => { root.dataset.activeFilter = 'all'; });
  const feedFilters = document.querySelector('[data-filter-scope="feed"]');
  const groupFilters = document.querySelector('[data-filter-scope="groups"]');
  feedFilters?.addEventListener('click', event => { const button=event.target.closest('.filter-chip'); if(button){feedFilters.dataset.activeFilter=button.dataset.filter;apply('feed');} });
  document.querySelector('#posts-search')?.addEventListener('input',()=>apply('feed'));
  groupFilters?.addEventListener('click', event => { const button=event.target.closest('.filter-chip'); if(button){groupFilters.dataset.activeFilter=button.dataset.filter;apply('groups');} });
  document.querySelector('#groups-search-toggle')?.addEventListener('click',()=>{const overlay=document.querySelector('#groups-search-overlay');overlay.hidden=false;overlay.querySelector('input').focus();});
  document.querySelector('#groups-search-close')?.addEventListener('click',()=>{const overlay=document.querySelector('#groups-search-overlay');overlay.hidden=true;overlay.querySelector('input').value='';apply('groups');});
  document.querySelector('#groups-search-input')?.addEventListener('input',()=>apply('groups'));
  const classify = item => { if (!item.dataset.category) { const text=normalize(item.textContent); item.dataset.category=text.includes('jdm')||text.includes('japon')?'JDM':text.includes('sport')||text.includes('circuit')?'Sport':text.includes('balad')||text.includes('sortie')?'Balades':text.includes('ancien')||text.includes('youngtimer')?'Anciennes':text.includes('projet')||text.includes('prépa')?'Project car':'Général'; } };
  const classifyAll = () => { document.querySelectorAll('#feed .post,#group-list .group').forEach(classify); apply('feed'); apply('groups'); };
  classifyAll(); new MutationObserver(classifyAll).observe(document.body,{childList:true,subtree:true});
  window.motrApplyFilters = classifyAll;
})();
