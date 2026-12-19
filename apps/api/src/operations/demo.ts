import type { FastifyInstance } from 'fastify';
import type { Context } from '../core/shared.js';
import { apiPrefix } from '../core/shared.js';

interface Work {
  id: string;
  version: number;
  draft: number;
}
/** Exercise the real publishing and permissions APIs, not a second privileged database write path.
 * Every person, file and event in this function is fictitious. */
export async function seedDemo(app: FastifyInstance, ctx: Context) {
  const { config } = ctx;
  if (config.mode !== 'demo' || config.database !== 'memory://' || config.host !== '127.0.0.1')
    throw new Error('仅可向临时本机演示库写入样例');
  const features = config.features;
  const expiresAt = new Date(+ctx.now() + 365 * 86400000).toISOString();
  let cookie = '';
  async function send<T = unknown>(
    route: string,
    body: object,
    method: 'POST' | 'PUT' = 'POST',
    extra: Record<string, string> = {},
  ) {
    const res = await app.inject({
      method,
      url: apiPrefix + route,
      headers: { 'x-site-request': '1', cookie, ...extra },
      payload: body,
    });
    if (res.statusCode !== 200) throw new Error(`创建样例失败 ${route}: ${res.body}`);
    const session = res.cookies.find((c) => c.name === 'team_session');
    if (session) cookie = `team_session=${session.value}`;
    return res.json<T>();
  }
  const publish = (d: Work) =>
    send<Work>(`/editor/documents/${d.id}/commands`, { action: 'publish', expectedVersion: d.version });
  const live = async (data: object) => publish(await send<Work>('/editor/documents', data));
  await send('/auth/demo', { as: 'owner' });
  await live({
    kind: 'site',
    title: 'Orbit Studio',
    summary: '开放设计工作室 · 本地演示，项目和人员均为虚构样例。',
    contact: 'studio@example.org',
  });
  const category = await live({ kind: 'category', title: '项目笔记' });
  let seasonId: string | undefined;
  if (features.seasons) {
    const season = await live({
      kind: 'season',
      title: '演示赛季',
      slug: 'demo-season',
      starts: '2026-09-01',
      ends: '2027-06-30',
      summary: '虚构样例，用于演示赛季归档。',
      blocks: [
        { type: 'text', heading: '示例赛季', body: '本页会自动聚合属于这个赛季的工程记录。' },
        { type: 'posts' },
      ],
    });
    seasonId = season.id;
    await send('/editor/current-season', { expectedVersion: 0, seasonId }, 'PUT');
  }
  const about = await live({
    kind: 'page',
    slot: 'about',
    title: '关于我们',
    summary: 'Orbit Studio 是一个虚构的开放设计工作室。',
    blocks: [
      {
        type: 'text',
        heading: '工作室开放日',
        body: '每次开放日，我们带来一件仍在打磨的作品。来访者试用原型，设计师记下问题。下一版发布时，我们会把改动和理由写进项目笔记。',
      },
      {
        type: 'text',
        heading: '项目笔记',
        body: '从一张草图到一次公开测试，记录设计决定背后的观察。',
        links: [{ label: '浏览项目笔记', target: { type: 'collection', name: 'posts' } }],
      },
    ],
  });
  const topic = await live({
    kind: 'page',
    title: '工作室开放日',
    slug: 'open-day',
    template: 'event',
    blocks: [
      {
        type: 'text',
        heading: '活动简介',
        body: '本期开放日邀请来访者试用第一版原型，下面是设计师的现场笔记。',
      },
      { type: 'posts', heading: '现场记录', mode: 'assigned' },
    ],
  });
  const post = await live({
    kind: 'post',
    title: '怎样整理一次测试记录？',
    slug: 'example-notes',
    categoryId: category.id,
    seasonId,
    targetPageId: topic.id,
    tags: ['设计', '原型'],
    blocks: [
      {
        type: 'text',
        heading: '先写问题，再记观察',
        body: '把测试条件、预期、实际观察和下一步分开记录。例如，试用者第一次打开目录时会去哪里找资料？先请对方完成任务，再问是什么让他选择了那个入口。',
      },
    ],
  });
  for (const [title, slug, body] of [
    [
      '从草图到原型，怎样组织一次设计评审？',
      'design-review',
      '带上任务限制、草图和可运行的原型。评审时先演示动作，再把不同方案放在相同条件下比较，最后记录下一轮要验证的假设。',
    ],
    [
      '开放日之后，我们重做了资料目录',
      'library-notes',
      '来访者记得自己要完成的任务，却不知道文件由哪个部门制作。我们把模板按用途排列，原来的部门分类保留为筛选项。',
    ],
  ])
    await live({
      kind: 'post',
      title,
      slug,
      categoryId: category.id,
      seasonId,
      byline: 'Orbit Studio',
      blocks: [{ type: 'text', body }],
    });
  if (features.members) {
    const person = await send<{ id: string }>('/archive/members', {
      name: '示例成员 01',
      code: 'SAMPLE-01',
      role: '项目记录',
      skills: ['文档'],
      notes: '仅档案员可见的合成备注。',
      assignments: seasonId
        ? [{ seasonId, group: '工程组', role: '项目记录', contribution: '整理样例' }]
        : [],
    });
    const profile = await send<Work>(`/archive/members/${person.id}/profile`, {
      kind: 'profile',
      title: '林星（演示）',
      slug: 'demo-member',
      role: '项目记录',
      skills: ['文档'],
      highlights: [post.id],
      seasons: seasonId
        ? [{ seasonId, group: '工程组', role: '项目记录', contribution: '编写开放日样例' }]
        : [],
    });
    await send(
      `/archive/members/${person.id}/consent`,
      { action: 'grant', revision: profile.draft, expiresAt, evidence: 'DEMO-ONLY' },
      'PUT',
    );
    await publish(profile);
    await live({
      kind: 'page',
      slot: 'members',
      title: '成员 · 演示',
      template: 'collection',
      blocks: [
        { type: 'text', body: '本页只有经授权的合成简介。' },
        { type: 'members', heading: '成员简介' },
      ],
    });
  }
  if (features.resources) {
    await live({
      kind: 'page',
      slot: 'resources',
      title: '分享资料',
      template: 'collection',
      blocks: [
        { type: 'text', heading: '资料说明', body: '按分类和标签查找资料。使用前请核对版本、作者和许可。' },
        { type: 'resources', heading: '可下载的样例' },
      ],
    });
    for (const visibility of ['public', 'team'] as const) {
      const name = visibility === 'public' ? '测试记录模板' : '内部交接清单';
      const content =
        visibility === 'public'
          ? '## 日期和条件\n\n## 预期与实际观察\n\n## 下一步'
          : '- 复核本期草稿\n- 核实人员任期\n- 交接资料许可';
      const boundary = '----site-demo-upload';
      const body = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${visibility}-demo.md"\r\nContent-Type: text/markdown\r\n\r\n# ${name}（合成演示）\n\n${content}\n\r\n--${boundary}--\r\n`,
      );
      const asset = await send<Work>('/editor/assets', body, 'POST', {
        'content-type': 'multipart/form-data; boundary=' + boundary,
      });
      await send(
        `/editor/assets/${asset.id}/permission`,
        {
          action: 'approve',
          expectedVersion: asset.version,
          scopes: ['file-' + visibility],
          reviewed: true,
          expiresAt,
          credit: '演示站',
          evidence: 'DEMO-ONLY',
        },
        'PUT',
      );
      await live({
        kind: 'resource',
        title: name + ' · 示例',
        summary: '仅用于本机联调的 Markdown 文件。',
        slug: `${visibility}-guide`,
        visibility,
        versionLabel: '1.0',
        category: '模板',
        tags: ['记录'],
        seasonId,
        license: visibility === 'public' ? 'CC0 1.0' : '仅限内部',
        credit: '演示站',
        source: { type: 'file', assetId: asset.id },
      });
    }
  }
  await live({
    kind: 'page',
    slot: 'home',
    title: '首页',
    blocks: [
      {
        type: 'hero',
        heading: 'Orbit Studio',
        body: '开放设计工作室。分享项目笔记、原型与设计资料。',
        buttons: [
          { label: '了解我们', target: { type: 'internal', id: about.id } },
          { label: '工作室开放日', target: { type: 'internal', id: topic.id } },
        ],
      },
      { type: 'posts', heading: '近期动态' },
      ...(features.members ? [{ type: 'members', heading: '成员' }] : []),
      ...(features.resources ? [{ type: 'resources', heading: '分享资料' }] : []),
    ],
  });
  const entry = (label: string, name: string) => ({ label, target: { type: 'collection', name } });
  await live({
    kind: 'menu',
    footer: [{ label: '工作室开放日', target: { type: 'internal', id: topic.id } }],
    header: [
      entry('首页', 'home'),
      { label: '关于我们', target: { type: 'internal', id: about.id } },
      ...(features.seasons ? [entry('赛季档案', 'seasons')] : []),
      entry('项目笔记', 'posts'),
      ...(features.members ? [entry('成员介绍', 'members')] : []),
      ...(features.resources ? [entry('资料分享', 'resources')] : []),
    ],
  });
  await send('/auth/logout', {});
}
