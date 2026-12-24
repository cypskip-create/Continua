import {workspaceRoute} from '@/lib/workspaceRoute.js';
// Route-accurate public layout skeletons. Labels are for assistive technology only.
export function WorkspaceSkeleton({path='/',label='Content is updating'}:{path?:string;label?:string}) {
 const {kind,variant,hasBottomNav}=workspaceRoute(path);
 const layout=variant??kind;
 return <main role="status" aria-label={label} aria-busy="true" className="workspace-skeleton" data-skeleton-kind={kind}>
  <span className="sr-only">{label}</span>
  <div aria-hidden="true" className="skeleton-content">
   {layout==='feed' ? (
    <>
     <header className="skeleton-header"><i className="skeleton-avatar"/><i className="skeleton-search flex-1"/><i className="skeleton-control"/></header>
     <div className="skeleton-tabs">{[0,1,2,3,4].map(i=><i key={i} className="skeleton-bar tiny"/>)}</div>
     <div className="skeleton-pills">{[0,1,2,3].map(i=><i key={i} className="skeleton-pill"/>)}</div>
     <div className="skeleton-route-rows">
      {[0,1,2,3].map(i=><div key={i} className="skeleton-feed-card">
       <div className="skeleton-feed-head"><i className="skeleton-avatar"/><div><i className="skeleton-bar title"/><i className="skeleton-bar short"/></div><i className="skeleton-pill tiny-pill"/></div>
       <i className="skeleton-bar full"/><i className="skeleton-bar wide"/><i className="skeleton-bar mid"/>
       <div className="skeleton-feed-actions">{[0,1,2,3,4].map(j=><i key={j} className="skeleton-bar tiny"/>)}</div>
      </div>)}
     </div>
    </>
   ) : layout==='stock' ? (
    <>
     <header className="skeleton-header"><i className="skeleton-control"/><div><i className="skeleton-bar title"/><i className="skeleton-bar short"/></div><div className="skeleton-header-right"><i className="skeleton-control"/><i className="skeleton-control"/></div></header>
     <div className="skeleton-hero-block"><i className="skeleton-value"/><i className="skeleton-bar short"/></div>
     <div className="skeleton-quote-matrix">{[0,1,2,3,4,5,6,7].map(i=><div key={i}><i className="skeleton-bar tiny"/><i className="skeleton-bar short"/></div>)}</div>
     <div className="skeleton-tabs">{[0,1,2,3,4,5,6].map(i=><i key={i} className="skeleton-bar tiny"/>)}</div>
     <div className="skeleton-plot tall"/>
     <div className="skeleton-pills">{[0,1,2,3,4,5].map(i=><i key={i} className="skeleton-pill"/>)}</div>
     <div className="skeleton-tabs">{[0,1,2,3,4,5].map(i=><i key={i} className="skeleton-bar tiny"/>)}</div>
    </>
   ) : layout==='portfolio' ? (
    <>
     <header className="skeleton-header"><i className="skeleton-bar title"/><div className="skeleton-header-right"><i className="skeleton-pill tiny-pill"/><i className="skeleton-control"/><i className="skeleton-control"/></div></header>
     <div className="skeleton-tabs">{[0,1,2,3,4,5].map(i=><i key={i} className="skeleton-bar tiny"/>)}</div>
     <div className="skeleton-hero-block"><i className="skeleton-bar short"/><i className="skeleton-value"/><i className="skeleton-bar mid"/></div>
     <div className="skeleton-metrics">{[0,1,2].map(i=><div key={i}><i className="skeleton-bar short"/><i className="skeleton-bar title"/></div>)}</div>
     <div className="skeleton-pills"><i className="skeleton-pill"/><i className="skeleton-pill"/></div>
     <div className="skeleton-plot"/>
     <div className="skeleton-route-rows">{[0,1,2].map(i=><div key={i} className="skeleton-instrument"><i className="skeleton-avatar"/><div><i className="skeleton-bar title"/><i className="skeleton-bar short"/></div><i className="skeleton-bar tiny"/></div>)}</div>
    </>
   ) : layout==='markets' ? (
    <>
     <header className="skeleton-header"><i className="skeleton-brand-mark"/><i className="skeleton-bar title"/><div className="skeleton-header-right"><i className="skeleton-pill tiny-pill"/><i className="skeleton-control"/></div></header>
     <div className="skeleton-pills">{[0,1,2,3,4].map(i=><i key={i} className="skeleton-pill"/>)}</div>
     <div className="skeleton-index-row">{[0,1,2].map(i=><div key={i} className="skeleton-card-box"><i className="skeleton-bar short"/><i className="skeleton-bar title"/><i className="skeleton-bar tiny"/></div>)}</div>
     <div className="skeleton-route-rows">{[0,1,2,3,4].map(i=><div key={i} className="skeleton-instrument"><i className="skeleton-avatar"/><div><i className="skeleton-bar title"/><i className="skeleton-bar short"/></div><i className="skeleton-bar tiny"/></div>)}</div>
    </>
   ) : layout==='account' ? (
    <>
     <header className="skeleton-header"><i className="skeleton-brand-mark"/><i className="skeleton-bar title"/><div className="skeleton-header-right"><i className="skeleton-control"/><i className="skeleton-control"/></div></header>
     <div className="skeleton-account-id"><i className="skeleton-avatar lg"/><div><i className="skeleton-bar title"/><i className="skeleton-bar short"/></div></div>
     <div className="skeleton-route-rows">{[0,1,2,3,4,5].map(i=><div key={i} className="skeleton-instrument"><i className="skeleton-control"/><div><i className="skeleton-bar title"/><i className="skeleton-bar short"/></div><i className="skeleton-bar tiny"/></div>)}</div>
    </>
   ) : layout==='profile' ? (
    <>
     <section className="skeleton-profile"><div/><i className="skeleton-avatar lg"/><i className="skeleton-bar title"/><i className="skeleton-bar mid"/></section>
     <div className="skeleton-tabs">{[0,1,2].map(i=><i key={i} className="skeleton-bar short"/>)}</div>
     <div className="skeleton-route-rows">{[0,1,2].map(i=><div key={i} className="skeleton-feed-card"><i className="skeleton-bar full"/><i className="skeleton-bar wide"/></div>)}</div>
    </>
   ) : layout==='home' ? (
    <>
     <header className="skeleton-header"><i className="skeleton-brand-mark"/><i className="skeleton-bar title"/><div className="skeleton-header-right"><i className="skeleton-pill tiny-pill"/><i className="skeleton-control"/></div></header>
     <div className="skeleton-session"><i className="skeleton-bar mid"/><i className="skeleton-pill tiny-pill"/></div>
     <section className="skeleton-portfolio">
      <div className="skeleton-toolbar"><i className="skeleton-bar short"/><div>{[0,1,2,3,4].map(i=><i key={i} className="skeleton-bar tiny"/>)}</div></div>
      <i className="skeleton-value"/><i className="skeleton-bar mid"/>
      <div className="skeleton-plot"/>
      <div className="skeleton-metrics">{[0,1,2].map(i=><div key={i}><i className="skeleton-bar short"/><i className="skeleton-bar title"/></div>)}</div>
     </section>
     <div className="skeleton-toolbar"><i className="skeleton-bar title"/><i className="skeleton-bar tiny"/></div>
     <div className="skeleton-route-rows">{[0,1,2].map(i=><div key={i} className="skeleton-instrument"><i className="skeleton-avatar"/><div><i className="skeleton-bar title"/><i className="skeleton-bar short"/></div><i className="skeleton-bar tiny"/></div>)}</div>
    </>
   ) : (
    <>
     <header className="skeleton-header"><i className="skeleton-control"/><i className="skeleton-bar title"/><i className="skeleton-control" style={{marginLeft:'auto'}}/></header>
     <div className="skeleton-search"/>
     <div className="skeleton-route-rows">{[0,1,2,3,4].map(i=><div key={i} className="skeleton-instrument"><i className="skeleton-avatar"/><div><i className="skeleton-bar title"/><i className="skeleton-bar short"/></div><i className="skeleton-bar tiny"/></div>)}</div>
    </>
   )}
  </div>
  {hasBottomNav && <div className="skeleton-bottom" aria-hidden="true">{[0,1,2,3,4].map(i=><i key={i}/>)}</div>}
 </main>;
}
