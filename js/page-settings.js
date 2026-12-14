(function(){
  'use strict';const {node,note,button}=DashboardPages;
  if(window.DevelopmentDiagnostics){DashboardPages.register('settings',()=>DashboardPages.legacy({build(view){const actions=node('div',null,'hr');actions.append(button('지표 표시·우선순위 설정',()=>openModal()),button('검증·진단 열기',()=>DashboardShell.navigate('/diagnostics')));const alertHost=node('div');alertHost.dataset.module='alert-settings';window.MYInvestAlertSettingsV1?.shared?.mount(alertHost);view.append(actions,alertHost)}}));return}
  DashboardPages.register('settings',()=>DashboardPages.legacy({
    build(view){const actions=node('div',null,'hr');actions.dataset.shellControl='true';actions.append(button('지표 표시·우선순위 설정',()=>openModal()),button('연결 진단',()=>openDg()));const accountHost=node('div');accountHost.dataset.module='account-connection-check';window.MYInvestAccountConnectionCheckV1?.mount(accountHost);const alertHost=node('div');alertHost.dataset.module='alert-settings';window.MYInvestAlertSettingsV1?.shared?.mount(alertHost);view.append(actions,accountHost,alertHost,node('div',null,'settings-status'),note('기존 사용자 설정 저장 방식을 유지합니다. 개발 점검 환경의 저장 제한·권한은 확대하지 않습니다. 인증정보·토큰·API 키는 표시하지 않습니다.'))},
    update(view,ctx){const target=view.querySelector('.settings-status'),state=ctx.state();target.replaceChildren();
      for(const text of ['로그인: '+(state.authenticated?'인증됨':'로그아웃'),'시장 데이터: '+(state.publicConnected?'기존 연결 사용':'미연결'),'계좌 조회: '+(!state.privateReads?'현재 개발 중계 범위에서 차단':'기존 조회 전용 경로'),'NH 상태: '+NH_STATUS])target.append(note(text));
    }
  }));
})();
