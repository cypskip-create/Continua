// Public route geometry only. Never contains cached account values or decisions.
export function workspaceRoute(path='/'){
 if(path.startsWith('/profile/'))return {kind:'profile',variant:'profile',label:'Trader profile',hasBottomNav:false};
 if(path.startsWith('/traders-hub')||path.startsWith('/post/'))return {kind:'feed',variant:'feed',label:'TradersHub',hasBottomNav:path==='/traders-hub'};
 if(path.startsWith('/stock/'))return {kind:'stock',variant:'stock',label:'Stock research',hasBottomNav:false};
 if(path.startsWith('/track-investments'))return {kind:'portfolio',variant:'portfolio',label:'Portfolio',hasBottomNav:true};
 if(path.startsWith('/watchlist'))return {kind:'list',variant:'list',label:'Watchlist',hasBottomNav:false};
 if(path==='/markets')return {kind:'list',variant:'markets',label:'Markets',hasBottomNav:true};
 if(path.startsWith('/markets/')||path.startsWith('/sector'))return {kind:'list',variant:'list',label:'Markets',hasBottomNav:false};
 if(path.startsWith('/engine'))return {kind:'engine',variant:'engine',label:'Continua Engine',hasBottomNav:false};
 if(path.startsWith('/discover')||path.startsWith('/learn')||path.startsWith('/research'))return {kind:'research',variant:'research',label:'Research',hasBottomNav:false};
 if(path==='/account')return {kind:'profile',variant:'account',label:'Your account',hasBottomNav:true};
 if(path.startsWith('/settings'))return {kind:'profile',variant:'settings',label:'Settings',hasBottomNav:false};
 return {kind:'home',variant:'home',label:'Home',hasBottomNav:true};
}
