import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, CalendarClock, Columns3, Download, List, Plus, RotateCcw, Search, X } from 'lucide-react';
import { formatPrice, getResidence, LEVELS } from '../tower/config';
import { validateIndianMobile } from '../lib/utils';
import { SOURCES, STAGES, isoDay, unitStates, useCrm, type Lead, type Source, type Stage } from './store';
import './crm.css';

const VIEWS = [
  ['pipeline', 'Pipeline', Columns3],
  ['leads', 'All leads', List],
  ['followups', 'Follow-ups', CalendarClock],
  ['inventory', 'Inventory', Building2],
] as const;
type View = (typeof VIEWS)[number][0];

const value = (l: Lead) => getResidence(l.floor).priceCr;
const money = (leads: Lead[]) => `₹${leads.reduce((sum, l) => sum + value(l), 0).toFixed(1)} Cr`;
const day = (iso: string) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'None');
const isOpen = (l: Lead) => l.stage !== 'Booked' && l.stage !== 'Lost';

const exportCsv = (leads: Lead[]) => {
  // A leading =, +, - or @ would run as a formula in a spreadsheet, so those cells are quoted as text.
  const cell = (v: string | number) => `"${String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
  const rows = [['Name', 'Phone', 'Email', 'Floor', 'Stage', 'Source', 'Follow-up'], ...leads.map((l) => [l.name, l.phone, l.email, l.floor, l.stage, l.source, l.followUp])];
  const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `leads-${isoDay()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
};

const Row: React.FC<{ lead: Lead; open: (id: string) => void }> = ({ lead, open }) => (
  <tr>
    <td>
      <button type="button" className="link" onClick={() => open(lead.id)}>
        {lead.name}
      </button>
    </td>
    <td>{lead.stage}</td>
    <td>{lead.floor}</td>
    <td>{formatPrice(value(lead))}</td>
    <td>{lead.source}</td>
    <td className={isOpen(lead) && lead.followUp && lead.followUp < isoDay() ? 'late' : ''}>{day(lead.followUp)}</td>
  </tr>
);

const Table: React.FC<{ leads: Lead[]; open: (id: string) => void; empty: string }> = ({ leads, open, empty }) =>
  leads.length === 0 ? (
    <p className="empty">{empty}</p>
  ) : (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {['Name', 'Stage', 'Floor', 'Value', 'Source', 'Follow-up'].map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {leads.map((l) => (
            <Row key={l.id} lead={l} open={open} />
          ))}
        </tbody>
      </table>
    </div>
  );

const Pipeline: React.FC<{ leads: Lead[]; open: (id: string) => void }> = ({ leads, open }) => {
  const move = useCrm((s) => s.move);
  const [over, setOver] = useState<Stage | null>(null);
  return (
    <div className="board">
      {STAGES.map((stage) => {
        const mine = leads.filter((l) => l.stage === stage);
        return (
          <section
            key={stage}
            className={over === stage ? 'column is-over' : 'column'}
            aria-label={stage}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(stage);
            }}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(null)}
            onDrop={(e) => {
              e.preventDefault();
              move(e.dataTransfer.getData('text/plain'), stage);
              setOver(null);
            }}
          >
            <h2>
              {stage} <span>{mine.length}</span>
            </h2>
            <p>{money(mine)}</p>
            {mine.map((l) => (
              <button key={l.id} type="button" className="card" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', l.id)} onClick={() => open(l.id)}>
                <strong>{l.name}</strong>
                <span>
                  Floor {l.floor}, {formatPrice(value(l))}
                </span>
                <span>
                  {l.source}. Follow-up {day(l.followUp).toLowerCase()}
                </span>
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
};

const Inventory: React.FC<{ leads: Lead[] }> = ({ leads }) => {
  const units = unitStates(leads);
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {['Floor', 'Status', 'Price', 'Interested buyers'].map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...units].reverse().map((u) => (
            <tr key={u.level}>
              <td>{u.level}</td>
              <td>
                <span className={`state is-${u.state}`}>{u.state}</span>
              </td>
              <td>{formatPrice(u.priceCr)}</td>
              <td>
                <span className="meter" style={{ width: `${u.interested * 28}px` }} /> {u.interested}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const Drawer: React.FC<{ lead: Lead; close: () => void }> = ({ lead, close }) => {
  const { move, note, schedule } = useCrm();
  const [text, setText] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} className="drawer" onClose={close} aria-label={lead.name}>
      <header>
        <h2>{lead.name}</h2>
        <button type="button" className="icon" onClick={close} aria-label="Close">
          <X size={16} />
        </button>
      </header>
      <p>
        {lead.phone}
        <br />
        {lead.email}
        <br />
        Floor {lead.floor}, {formatPrice(value(lead))}
      </p>
      <label>
        Stage
        <select value={lead.stage} onChange={(e) => move(lead.id, e.target.value as Stage)}>
          {STAGES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <label>
        Next follow-up
        <input type="date" value={lead.followUp} onChange={(e) => schedule(lead.id, e.target.value)} />
      </label>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          note(lead.id, text.trim());
          setText('');
        }}
      >
        <label>
          Add a note
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <button type="submit" className="primary">
          Save note
        </button>
      </form>
      <ol className="history">
        {lead.activity.map((a, i) => (
          <li key={`${a.at}-${i}`}>
            {a.text}
            <time dateTime={a.at}>{new Date(a.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</time>
          </li>
        ))}
      </ol>
    </dialog>
  );
};

const NewLeadDialog: React.FC<{ close: () => void; created: (id: string) => void }> = ({ close, created }) => {
  const add = useCrm((s) => s.add);
  const ref = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  useEffect(() => ref.current?.showModal(), []);
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const get = (k: string) => String(data.get(k) ?? '').trim();
    if (get('name').length < 2) return setError('Enter a name.');
    if (!validateIndianMobile(get('phone'))) return setError('Enter a 10 digit Indian mobile number.');
    const id = add({ name: get('name'), phone: get('phone'), email: get('email'), floor: Number(get('floor')), source: get('source') as Source, note: get('note') });
    close();
    created(id);
  };
  return (
    <dialog ref={ref} className="modal" onClose={close} aria-label="New lead">
      <form onSubmit={submit} noValidate>
        <h2>New lead</h2>
        <label>
          Name
          <input name="name" autoFocus />
        </label>
        <label>
          Mobile number
          <input name="phone" type="tel" />
        </label>
        <label>
          Email
          <input name="email" type="email" />
        </label>
        <label>
          Floor
          <select name="floor" defaultValue={LEVELS}>
            {Array.from({ length: LEVELS }, (_, i) => i + 1).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Source
          <select name="source" defaultValue="Walk-in">
            {SOURCES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Note
          <textarea name="note" rows={2} />
        </label>
        {error && (
          <p className="late" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Add lead
          </button>
        </footer>
      </form>
    </dialog>
  );
};

export const Crm: React.FC = () => {
  const { leads, reset } = useCrm();
  const [view, setView] = useState<View>('pipeline');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select, dialog');
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') {
        e.preventDefault();
        search.current?.focus();
      }
      if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setAdding(true);
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);

  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? leads.filter((l) => `${l.name} ${l.phone} ${l.email} ${l.source} floor ${l.floor}`.toLowerCase().includes(q)) : leads;
  }, [leads, query]);
  const due = found.filter((l) => isOpen(l) && l.followUp && l.followUp <= isoDay()).sort((a, b) => a.followUp.localeCompare(b.followUp));
  const title = VIEWS.find(([id]) => id === view)![1];
  const lead = leads.find((l) => l.id === openId);

  return (
    <div className="crm">
      <nav aria-label="Sales desk">
        <strong>Sales desk</strong>
        {VIEWS.map(([id, label, Icon]) => (
          <button key={id} type="button" aria-current={view === id ? 'page' : undefined} onClick={() => setView(id)}>
            <Icon size={15} /> {label}
            {id === 'followups' && due.length > 0 && <span>{due.length}</span>}
          </button>
        ))}
        <div className="foot">
          <a href="#">Website</a>
          <a href="#tower">3D tower</a>
          <button type="button" onClick={() => window.confirm('Replace all leads in this browser with the demo set?') && reset()}>
            <RotateCcw size={14} /> Reset demo
          </button>
          <p>Demo data. Everything stays in this browser.</p>
        </div>
      </nav>
      <main>
        <header>
          <h1>{title}</h1>
          <label className="find">
            <Search size={14} />
            <input ref={search} type="search" placeholder="Search leads  /" aria-label="Search leads" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <button type="button" onClick={() => exportCsv(found)}>
            <Download size={14} /> Export
          </button>
          <button type="button" className="primary" onClick={() => setAdding(true)}>
            <Plus size={14} /> New lead
          </button>
        </header>
        <p className="summary">
          {found.filter(isOpen).length} open leads worth {money(found.filter(isOpen))}. {found.filter((l) => l.stage === 'Booked').length} booked.
        </p>
        {view === 'pipeline' && <Pipeline leads={found} open={setOpenId} />}
        {view === 'leads' && <Table leads={found} open={setOpenId} empty="No lead matches that search." />}
        {view === 'followups' && <Table leads={due} open={setOpenId} empty="Nothing is due today." />}
        {view === 'inventory' && <Inventory leads={leads} />}
      </main>
      {lead && <Drawer key={lead.id} lead={lead} close={() => setOpenId(null)} />}
      {adding && <NewLeadDialog close={() => setAdding(false)} created={setOpenId} />}
    </div>
  );
};
