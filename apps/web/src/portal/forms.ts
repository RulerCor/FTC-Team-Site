export const forms: Record<string, [string, ...string[]]> = {
  message: ['访客留言', '想对队伍说的话'],
  question: ['战队问答', '想问什么？'],
  join: ['加入战队', '感兴趣的方向与希望参与的工作', '可参加的时段'],
  workshop: ['邀请我们开展讲座', '学校或机构', '适合的年级、人数与希望学习的主题', '时间与场地'],
  partner: ['交流合作', '学校、战队或机构', '希望怎样合作？'],
  sponsor: ['赞助合作', '企业或机构', '可提供的帮助与合作意向'],
  event: ['活动报名', '参加人数', '想了解什么？'],
  feedback: ['问题反馈', '页面或资源名称', '遇到了什么问题？'],
  contribute: ['资源投稿', '资源名称与作者', '公开链接（HTTPS）', '用途与分享许可'],
  engineering: ['提出工程问题', '谁遇到了困难？', '在哪个场景发生？', '现在怎么解决？'],
  merch: ['周边咨询', '款式、数量与想了解的问题'],
};
export const roles: Record<string, string> = {
  admin: '管理员',
  editor: '内容编辑',
  inbox: '收件员',
  member: '队员',
  archivist: '档案员',
  publisher: '审核发布员',
};
export const states = ['待处理', '跟进中', '已完成', '不跟进'];
export const shareable = ['message', 'question'];
export const contactOptional = ['message', 'feedback', 'question'];
