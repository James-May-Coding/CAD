// app.js — Maple County CAD (Firebase-powered)
// Replace firebaseConfig with your project's config from Firebase console

const firebaseConfig = {
    apiKey: "AIzaSyB5Z1paKlQojO7mUXm6ANrm8xh9Ag9lUs0",
    authDomain: "cad-30a7d.firebaseapp.com",
    projectId: "cad-30a7d",
    storageBucket: "cad-30a7d.firebasestorage.app",
    messagingSenderId: "99512616981",
    appId: "1:99512616981:web:b29ce87b6bd27432a3e61c",
    measurementId: "G-F8W1NJFVMM"
  };
  
  // Initialize Firebase
  firebase.initializeApp(firebaseConfig);
  const auth = firebase.auth();
  const db = firebase.firestore();
  
  // Collections
  const CALLS = db.collection('calls');
  const UNITS = db.collection('units');
  const PLATES = db.collection('plates');
  const USERS = db.collection('users'); // store users with roles { uid, displayName, role: 'admin' | 'dispatcher' }
  
  const STATUS_OPTIONS = ["Open","Active","On Scene","Closed"];
  const UNIT_STATUS = ["Available","En Route","On Scene","Busy","Out of Service"];
  
  let currentUser = null;
  let currentRole = null; // 'admin' or 'dispatcher'
  
  // UI elements
  const statusEl = document.getElementById('status');
  const callsTbody = document.querySelector('#callsTable tbody');
  const unitsList = document.getElementById('unitsList');
  
  // Helpers
  function nowStr(){ return new Date().toISOString().replace('T',' ').split('.')[0]; }
  function setStatus(s){ statusEl.textContent = s; }
  function escapeHtml(s){ if(!s) return ''; return (''+s).replace(/[&<>"']/g, c=>({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c])); }
  function uidGen(){ return db.collection('_ids').doc().id; } // not used for calls (calls use Firestore auto-id or numeric id)
  
  // ---------- Auth ----------
  const btnSignIn = document.getElementById('btnSignIn');
  const btnSignOut = document.getElementById('btnSignOut');
  const roleBadge = document.getElementById('roleBadge');
  
  btnSignIn.addEventListener('click', async ()=>{
    const provider = new firebase.auth.GoogleAuthProvider();
    try{
      await auth.signInWithPopup(provider);
    }catch(e){ alert('Sign-in failed: '+e.message); }
  });
  
  btnSignOut.addEventListener('click', ()=> auth.signOut());
  
  // On auth change — we check users collection for role
  auth.onAuthStateChanged(async user=>{
    currentUser = user;
    if(user){
      setStatus('Signed in as '+(user.displayName||user.email));
      document.getElementById('btnSignIn').style.display='none';
      document.getElementById('btnSignOut').style.display='inline-block';
      // Ensure user doc exists
      const udoc = await USERS.doc(user.uid).get();
      if(!udoc.exists){
        // default to dispatcher (admins will mark via console or firestore UI)
        await USERS.doc(user.uid).set({ uid: user.uid, displayName: user.displayName||'', role: 'dispatcher' });
        currentRole = 'dispatcher';
      } else {
        currentRole = udoc.data().role || 'dispatcher';
      }
      roleBadge.style.display='inline-block';
      roleBadge.textContent = currentRole.toUpperCase();
      if(currentRole==='admin') roleBadge.style.background = 'linear-gradient(90deg,var(--accent),var(--accent-2))';
      else roleBadge.style.background = 'rgba(255,255,255,0.02)';
      // start listeners (if not started)
      startRealtime();
    } else {
      setStatus('Not signed in');
      document.getElementById('btnSignIn').style.display='inline-block';
      document.getElementById('btnSignOut').style.display='none';
      roleBadge.style.display='none';
      stopRealtime();
    }
  });
  
  // ---------- Realtime listeners ----------
  let unsubCalls = null, unsubUnits = null, unsubPlates = null;
  function startRealtime(){
    if(unsubCalls) return;
    unsubCalls = CALLS.orderBy('time_opened_ts','desc').onSnapshot(snap=>{
      // we'll map into local array and render
      const docs = [];
      snap.forEach(d=> docs.push({ id: d.id, ...d.data() }));
      renderCalls(docs);
    }, err => console.error('calls snapshot', err));
  
    unsubUnits = UNITS.orderBy('unit_id').onSnapshot(snap=>{
      const docs = []; snap.forEach(d=> docs.push({ id: d.id, ...d.data() }));
      renderUnits(docs);
    });
  
    unsubPlates = PLATES.orderBy('plate').onSnapshot(snap=>{
      // just keep plates in local cache if needed
    });
  }
  
  function stopRealtime(){
    if(unsubCalls){ unsubCalls(); unsubCalls = null; }
    if(unsubUnits){ unsubUnits(); unsubUnits = null; }
    if(unsubPlates){ unsubPlates(); unsubPlates = null; }
  }
  
  // ---------- Calls rendering & actions ----------
  const searchEl = document.getElementById('search');
  const filterStatusEl = document.getElementById('filterStatus');
  
  function renderCalls(callDocs){
    const q = searchEl.value.trim().toLowerCase();
    const statusFilter = filterStatusEl.value;
    callsTbody.innerHTML = '';
    // callDocs are ordered newest-first
    callDocs.forEach(c=>{
      if(statusFilter !== 'All' && c.status !== statusFilter) return;
      const payload = (`${c.id} ${c.location} ${c.description} ${(c.units||[]).join(' ')}`).toLowerCase();
      if(q && !payload.includes(q)) return;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>#${c.custom_id || c.id}</td>
        <td>${c.time_opened}</td>
        <td>${escapeHtml(c.location)}</td>
        <td>${(c.units||[]).map(u=>`<strong>${escapeHtml(u)}</strong>`).join(', ')}</td>
        <td>${statusBadge(c.status)}</td>
        <td>
          <div class="actions-row">
            <button class="small-btn" onclick="openEditCall('${c.id}')">Edit</button>
            <button class="small-btn primary" onclick="openAssignUnits('${c.id}')">Assign</button>
            <button class="small-btn" onclick="closeCall('${c.id}')">Close</button>
            ${currentRole==='admin' ? `<button class="small-btn" onclick="deleteCall('${c.id}')" style="color:var(--danger)">Delete</button>` : ''}
          </div>
        </td>`;
      tr.ondblclick = ()=> openEditCall(c.id);
      callsTbody.appendChild(tr);
    });
  
    updateStatsFromDOM();
  }
  
  function statusBadge(s){
    if(!s) s='Open';
    if(s==='Open') return `<span class="badge open">${s}</span>`;
    if(s==='Active') return `<span class="badge active">${s}</span>`;
    if(s==='On Scene') return `<span class="badge scene">${s}</span>`;
    return `<span class="badge closed">${s}</span>`;
  }
  
  // create call
  async function createCallObj({ location, description, units, status }){
    if(!currentUser) return alert('Sign in first');
    const ts = firebase.firestore.Timestamp.now();
    // custom incremental numeric id — optional; we'll store Firestore doc ID but also a custom auto-increment using a transaction on a counters doc
    const counterRef = db.collection('meta').doc('counters');
    let customId = null;
    try{
      await db.runTransaction(async tx=>{
        const snap = await tx.get(counterRef);
        const current = snap.exists ? (snap.data().calls||0) : 0;
        const next = current + 1;
        tx.set(counterRef, { calls: next }, { merge: true });
        customId = next;
      });
    }catch(e){
      console.warn('counter txn failed', e);
    }
  
    const payload = {
      custom_id: customId,
      time_opened: nowStr(),
      time_opened_ts: ts,
      location: location || 'Unknown',
      description: description || '',
      status: status || 'Open',
      units: units || [],
      created_by: currentUser.uid
    };
    await CALLS.add(payload);
    setStatus('Call created');
  }
  
  // edit call (open modal)
  window.openEditCall = async function(docId){
    const doc = await CALLS.doc(docId).get();
    if(!doc.exists) return alert('Call not found');
    const c = { id: doc.id, ...doc.data() };
    const content = document.getElementById('modalContent');
    content.innerHTML = `
      <h2>Edit Call ${c.custom_id || c.id}</h2>
      <div class="row"><div class="col"><label>Location</label><input class="text" id="editLoc" value="${escapeHtml(c.location)}" /></div>
      <div class="col"><label>Status</label><select class="text" id="editStatus">${STATUS_OPTIONS.map(s=>`<option ${s===c.status?'selected':''}>${s}</option>`).join('')}</select></div></div>
      <label>Description</label><textarea class="text" id="editDesc">${escapeHtml(c.description)}</textarea>
      <label>Assigned Units (comma separated)</label><input class="text" id="editUnits" value="${escapeHtml((c.units||[]).join(', '))}" />
      <div class="modal-actions">
        <button class="btn" onclick="closeModal()">Cancel</button>
        ${currentRole==='admin' ? `<button class="btn warn" onclick="deleteCall('${c.id}')">Delete</button>` : ''}
        <button class="btn primary" onclick="saveCallEdit('${c.id}')">Save</button>
      </div>`;
    openModal();
  };
  
  window.saveCallEdit = async function(docId){
    const loc = document.getElementById('editLoc').value.trim() || 'Unknown';
    const desc = document.getElementById('editDesc').value.trim();
    const units = (document.getElementById('editUnits').value || '').split(',').map(s=>s.trim()).filter(Boolean);
    const status = document.getElementById('editStatus').value;
    await CALLS.doc(docId).update({
      location: loc, description: desc, units, status
    });
    setStatus('Call updated');
    closeModal();
  };
  
  window.deleteCall = async function(docId){
    if(currentRole !== 'admin'){ return alert('Only admins may delete calls'); }
    if(!confirm('Delete call?')) return;
    await CALLS.doc(docId).delete();
    setStatus('Call deleted');
    closeModal();
  };
  
  window.closeCall = async function(docId){
    if(!confirm('Close this call?')) return;
    await CALLS.doc(docId).update({ status: 'Closed' });
    setStatus('Call closed');
  };
  
  // Assign units
  window.openAssignUnits = async function(docId){
    const doc = await CALLS.doc(docId).get();
    if(!doc.exists) return alert('Not found');
    const c = { id: doc.id, ...doc.data() };
    const content = document.getElementById('modalContent');
    content.innerHTML = `
      <h2>Assign Units — ${c.custom_id || c.id}</h2>
      <label>Assigned Units (comma separated)</label>
      <input class="text" id="assignUnits" value="${escapeHtml((c.units||[]).join(', '))}" />
      <div class="modal-actions">
        <button class="btn" onclick="closeModal()">Cancel</button>
        <button class="btn primary" onclick="saveAssignedUnits('${c.id}')">Save</button>
      </div>`;
    openModal();
  };
  
  window.saveAssignedUnits = async function(docId){
    const units = (document.getElementById('assignUnits').value || '').split(',').map(s=>s.trim()).filter(Boolean);
    await CALLS.doc(docId).update({ units });
    setStatus('Assigned units saved');
    closeModal();
  };
  
  // ---------- Units ----------
  function renderUnits(unitDocs){
    unitsList.innerHTML = '';
    unitDocs.forEach((u, idx)=>{
      const div = document.createElement('div');
      div.className = 'unit-item';
      div.innerHTML = `
        <div>
          <div style="font-weight:700">${escapeHtml(u.unit_id)} ${u.name?('&nbsp;&middot;&nbsp;'+escapeHtml(u.name)):""}</div>
          <div class="muted">Status: ${u.status || UNIT_STATUS[0]}</div>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px">
          <button class="small-btn" onclick="editUnit('${u.id}')">Edit</button>
          <button class="small-btn" onclick="removeUnit('${u.id}')" style="color:var(--danger)">Remove</button>
        </div>`;
      unitsList.appendChild(div);
    });
  }
  
  document.getElementById('btnAddUnit').addEventListener('click', ()=>{
    const content = document.getElementById('modalContent');
    content.innerHTML = `
      <h2>Add Unit</h2>
      <div class="row"><div class="col"><label>Unit ID</label><input class="text" id="newUnitID" /></div>
      <div class="col"><label>Name / Callsign</label><input class="text" id="newUnitName" /></div></div>
      <label>Status</label><select class="text" id="newUnitStatus">${UNIT_STATUS.map(s=>`<option>${s}</option>`).join('')}</select>
      <div class="modal-actions">
        <button class="btn" onclick="closeModal()">Cancel</button>
        <button class="btn primary" onclick="createUnit()">Create</button>
      </div>`;
    openModal();
  });
  
  window.createUnit = async function(){
    const id = document.getElementById('newUnitID').value.trim();
    if(!id) return alert('Unit ID required');
    const name = document.getElementById('newUnitName').value.trim();
    const status = document.getElementById('newUnitStatus').value;
    await UNITS.add({ unit_id: id, name, status });
    setStatus('Unit added');
    closeModal();
  };
  
  window.editUnit = async function(docId){
    const d = await UNITS.doc(docId).get();
    if(!d.exists) return alert('Not found');
    const u = { id: d.id, ...d.data() };
    const content = document.getElementById('modalContent');
    content.innerHTML = `
      <h2>Edit Unit ${u.unit_id}</h2>
      <div class="row"><div class="col"><label>Unit ID</label><input class="text" id="editUnitID" value="${escapeHtml(u.unit_id)}" disabled /></div>
      <div class="col"><label>Name</label><input class="text" id="editUnitName" value="${escapeHtml(u.name)}" /></div></div>
      <label>Status</label><select class="text" id="editUnitStatus">${UNIT_STATUS.map(s=>`<option ${s===u.status?'selected':''}>${s}</option>`).join('')}</select>
      <div class="modal-actions">
        <button class="btn" onclick="closeModal()">Cancel</button>
        <button class="btn warn" onclick="removeUnit('${u.id}')">Remove</button>
        <button class="btn primary" onclick="saveUnit('${u.id}')">Save</button>
      </div>`;
    openModal();
  };
  
  window.saveUnit = async function(docId){
    const name = document.getElementById('editUnitName').value.trim();
    const status = document.getElementById('editUnitStatus').value;
    await UNITS.doc(docId).update({ name, status });
    setStatus('Unit updated');
    closeModal();
  };
  
  window.removeUnit = async function(docId){
    if(!confirm('Remove unit?')) return;
    const d = await UNITS.doc(docId).get();
    const id = d.exists ? d.data().unit_id : null;
    await UNITS.doc(docId).delete();
    // remove from assigned calls
    const callsSnap = await CALLS.get();
    const batch = db.batch();
    callsSnap.forEach(doc => {
      const data = doc.data();
      if(data.units && id){
        const newUnits = data.units.filter(u => u !== id);
        if(newUnits.length !== data.units.length){
          batch.update(CALLS.doc(doc.id), { units: newUnits });
        }
      }
    });
    await batch.commit();
    setStatus('Unit removed');
    closeModal();
  };
  
  document.getElementById('btnCycleSelected').addEventListener('click', async ()=>{
    // quick prompt to choose a unit to cycle
    const snapshot = await UNITS.orderBy('unit_id').get();
    const items = [];
    snapshot.forEach((d, i)=> items.push({ idx: i, id: d.id, ...d.data() }));
    if(items.length === 0) return alert('No units');
    const list = items.map((it,i)=> `${i}: ${it.unit_id} (${it.status})`).join('\n');
    const pick = prompt('Choose index to cycle status:\n'+list);
    if(pick === null) return;
    const idx = parseInt(pick,10);
    if(isNaN(idx) || idx < 0 || idx >= items.length) return alert('Invalid selection');
    const selected = items[idx];
    const cur = selected.status || UNIT_STATUS[0];
    const i = UNIT_STATUS.indexOf(cur);
    const next = UNIT_STATUS[(i+1)%UNIT_STATUS.length];
    await UNITS.doc(selected.id).update({ status: next });
    setStatus(`Cycled ${selected.unit_id} → ${next}`);
  });
  
  // ---------- Plates ----------
  document.getElementById('btnLookup').addEventListener('click', async ()=>{
    const p = document.getElementById('plateInput').value.trim().toUpperCase();
    if(!p) return alert('Enter plate');
    const doc = await PLATES.doc(p).get();
    if(!doc.exists) return alert(`${p} not found`);
    const info = doc.data();
    document.getElementById('plateDisplay').value = `Plate: ${p}\nOwner: ${info.owner}\nNotes: ${info.notes}\nAdded: ${info.added}`;
  });
  
  document.getElementById('btnAddPlate').addEventListener('click', async ()=>{
    const p = prompt('Plate (e.g. ABC123)').trim().toUpperCase();
    if(!p) return;
    const owner = prompt('Owner / registered name for '+p, '') || '';
    const notes = prompt('Notes (RP details)', '') || '';
    await PLATES.doc(p).set({ plate: p, owner, notes, added: nowStr() });
    setStatus('Plate saved');
  });
  
  document.getElementById('btnRemovePlate').addEventListener('click', async ()=>{
    const p = document.getElementById('plateInput').value.trim().toUpperCase();
    if(!p) return alert('Enter plate');
    if(!confirm(`Remove ${p}?`)) return;
    await PLATES.doc(p).delete();
    setStatus('Plate removed');
  });
  
  // ---------- Import / Export ----------
  document.getElementById('btnExportJSON').addEventListener('click', async ()=>{
    // export calls + units + plates as one JSON
    const callsSnap = await CALLS.get();
    const unitsSnap = await UNITS.get();
    const platesSnap = await PLATES.get();
    const out = { calls: [], units: [], plates: {} };
    callsSnap.forEach(d=> out.calls.push({ id: d.id, ...d.data() }));
    unitsSnap.forEach(d=> out.units.push({ id: d.id, ...d.data() }));
    platesSnap.forEach(d=> { out.plates[d.id] = d.data(); });
    const blob = new Blob([JSON.stringify(out,null,2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `maple_cad_export_${new Date().toISOString().slice(0,10)}.json`; document.body.appendChild(a); a.click(); a.remove();
    setStatus('Exported JSON');
  });
  
  document.getElementById('btnExportCSV').addEventListener('click', async ()=>{
    const callsSnap = await CALLS.get();
    const rows = [['id','time_opened','location','status','units','description']];
    callsSnap.forEach(d=>{
      const c = d.data();
      rows.push([c.custom_id || d.id, c.time_opened, c.location, c.status, (c.units||[]).join('|'), (c.description||'').replace(/\n/g,' ')]);
    });
    const csv = rows.map(r=>r.map(cell=>`"${String(cell||'').replace(/"/g,'""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' }); const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `maple_calls_${new Date().toISOString().slice(0,10)}.csv`; document.body.appendChild(a); a.click(); a.remove();
    setStatus('Exported CSV');
  });
  
  document.getElementById('btnImport').addEventListener('click', ()=> document.getElementById('importFile').click());
  document.getElementById('importFile').addEventListener('change', e=>{
    const f = e.target.files[0];
    if(!f) return;
    const reader = new FileReader();
    reader.onload = async (ev)=>{
      try{
        const parsed = JSON.parse(ev.target.result);
        if(!confirm('Import will write the imported data into Firestore. Continue?')) return;
        // naive import: overwrite calls/units/plates
        const batch = db.batch();
        // Calls
        if(parsed.calls){
          parsed.calls.forEach(c=>{
            const ref = CALLS.doc();
            batch.set(ref, {
              custom_id: c.custom_id || null,
              time_opened: c.time_opened || nowStr(),
              time_opened_ts: firebase.firestore.Timestamp.fromDate(new Date()),
              location: c.location||'Unknown',
              description: c.description||'',
              status: c.status||'Open',
              units: c.units||[],
              created_by: currentUser ? currentUser.uid : null
            });
          });
        }
        // Units
        if(parsed.units){
          parsed.units.forEach(u=>{
            const ref = UNITS.doc();
            batch.set(ref, { unit_id: u.unit_id || '', name: u.name||'', status: u.status||UNIT_STATUS[0] });
          });
        }
        // Plates
        if(parsed.plates){
          Object.keys(parsed.plates).forEach(pid=>{
            const ref = PLATES.doc(pid);
            batch.set(ref, parsed.plates[pid]);
          });
        }
        await batch.commit();
        setStatus('Imported data into Firestore');
      }catch(err){ alert('Import failed: '+err.message); }
    };
    reader.readAsText(f);
  });
  
  // Clear local cache (just UI/local storage)
  document.getElementById('btnClear').addEventListener('click', ()=>{
    if(confirm('This clears only local UI caches (not Firestore). Continue?')) {
      setStatus('Cleared local caches');
      // nothing else needed — realtime reflects Firestore
    }
  });
  
  // ---------- Modal helpers ----------
  function openModal(){ document.getElementById('modalBackdrop').style.display='flex'; window.scrollTo(0,0); }
  function closeModal(){ document.getElementById('modalBackdrop').style.display='none'; document.getElementById('modalContent').innerHTML=''; }
  
  // ---------- Small helpers ----------
  function updateStatsFromDOM(){
    const total = document.querySelectorAll('#callsTable tbody tr').length;
    const open = Array.from(document.querySelectorAll('#callsTable tbody tr')).filter(tr=> tr.innerHTML.includes('badge open')).length;
    const active = Array.from(document.querySelectorAll('#callsTable tbody tr')).filter(tr=> tr.innerHTML.includes('badge active')).length;
    document.getElementById('statTotal').textContent = `Calls: ${total}`;
    document.getElementById('statOpen').textContent = `Open: ${open}`;
    document.getElementById('statActive').textContent = `Active: ${active}`;
  }
  
  // On input events
  searchEl.addEventListener('input', ()=> { /* triggers on snapshot re-render implicitly; we can force re-query by re-attaching listener — omitted for brevity */ renderLocalFilters(); });
  filterStatusEl.addEventListener('change', ()=> renderLocalFilters());
  
  function renderLocalFilters(){
    // Force re-query by reading the visible DOM and hiding rows that don't match filter (simpler than re-query snapshot)
    const q = searchEl.value.trim().toLowerCase();
    const statusFilter = filterStatusEl.value;
    document.querySelectorAll('#callsTable tbody tr').forEach(tr=>{
      const txt = tr.textContent.toLowerCase();
      const statusMatch = statusFilter === 'All' || tr.innerHTML.includes(`>${statusFilter}<`) || tr.innerHTML.includes(`>${statusFilter}`);
      const qMatch = !q || txt.includes(q);
      tr.style.display = (statusMatch && qMatch) ? '' : 'none';
    });
    updateStatsFromDOM();
  }
  
  // Kick off basic listeners only when signed in (onAuthState triggers startRealtime)
  
  // Keyboard shortcut to open New Call
  document.addEventListener('keydown', (e)=>{ if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='n'){ e.preventDefault(); document.getElementById('btnNewCall').click(); } });
  
  // New Call modal & creation (uses createCallObj)
  document.getElementById('btnNewCall').addEventListener('click', ()=>{
    const content = document.getElementById('modalContent');
    content.innerHTML = `
      <h2>New Call</h2>
      <div class="row"><div class="col"><label>Location</label><input class="text" id="newLoc" placeholder="Maple Street & 4th"/></div>
      <div class="col"><label>Status</label><select class="text" id="newStatus">${STATUS_OPTIONS.map(s=>`<option>${s}</option>`).join('')}</select></div></div>
      <label>Description</label><textarea class="text" id="newDesc" placeholder="Description / notes"></textarea>
      <label>Assign Units (comma separated)</label><input class="text" id="newUnits" placeholder="E.g. 1A-12, 1B-9"/>
      <div class="modal-actions">
        <button class="btn" onclick="closeModal()">Cancel</button>
        <button class="btn primary" onclick="(function(){ const form = { location: document.getElementById('newLoc').value, description: document.getElementById('newDesc').value, units: (document.getElementById('newUnits').value||'').split(',').map(s=>s.trim()).filter(Boolean), status: document.getElementById('newStatus').value }; createCallObj(form).then(()=>closeModal()); })()">Create</button>
      </div>`;
    openModal();
  });
  
  // initial message
  setStatus('Ready — sign in to start');
  