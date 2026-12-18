import {corpusCount,corpusUrl} from './corpus.mjs'
import {recognized,comments} from './community.mjs'
import {MIN_USES} from './totals.mjs'
import {supplement} from './supplements.mjs'

// Bounded observations only. Keep reports separate, even for the same phrase.
// No views, result-count estimates, topic metrics or list placements enter the threshold.
export const MIN_TEXTS = MIN_USES
const reports = new Map()
record(2016, 'text', 37510000, '微博含词信息约 3,751 万条', '洪荒之力', 'https://www.sinoss.net/c/2017-01-06/531466.shtml')
record(2020, 'text', 5420359, 'B站弹幕发送 5,420,359 次', '爷青回', 'https://www.jiemian.com/article/5343756.html')
function record(year, type, count, measure, names, url) {
  for (const name of names.split(' ')) {
    const report=Object.freeze({year,type,count,measure,url})
    reports.set(name,Object.freeze([...(reports.get(name)||[]),report]))
  }
}
record(2016, 'text', 62846000, '微博含词信息约 6,284.6 万条', '蓝瘦香菇', 'https://www.sinoss.net/c/2017-01-06/531466.shtml')
record(2019, 'text', 3200000, 'B站弹幕超过 320 万条，取保守下界', 'awsl', 'https://tech.sina.com.cn/csj/2019-12-05/doc-iihnzhfz3737241.shtml')
record(2019, 'list', null, 'B站年度弹幕报道列出的高频词', '妙啊', 'https://tech.sina.com.cn/csj/2019-12-05/doc-iihnzhfz3737241.shtml')
record(2023, 'text', 13200000, 'B站弹幕超过 1,320 万条，包含普通疑问', '啊？', 'https://company.cnstock.com/company/scp_gsxw/202312/5165277.htm')
record(2022, 'topic', 41000, '微博相关话题原创内容约 4.1 万条', '肯德基疯狂星期四', 'https://www.10100.com/article/5202152')
record(2011, 'topic', 450000, '微博相关信息超过 45 万条', '咆哮体', 'https://news.sina.cn/sa/2011-03-11/detail-ikftpnny4628066.d.html')
record(2021, 'topic', 573000, '抖音相关视频 57.3 万条', '打工人', 'https://www.admin5.com/article/20210203/985593.shtml')
record(2021, 'topic', 1100000, '微博话题讨论超过 110 万', '秋天的第一杯奶茶', 'https://www.sohu.com/a/482285720_116132')
record(2023, 'topic', 300000, '小红书“特种兵旅游”相关笔记超 30 万篇', '特种兵式旅游', 'https://www.kunming.cn/news/c/2023-05-11/13702746.shtml')
record(2023, 'topic', 2520000, '小红书主题笔记超过 252 万篇', '多巴胺穿搭', 'https://www.thepaper.cn/newsDetail_forward_23728939')
record(2023, 'topic', 2750000, '小红书相关笔记 275 万篇', '显眼包', 'https://www.ctg.cn/article/17546')
record(2023, 'topic', 230000, '小红书约 23 万人分享', 'Citywalk', 'https://www.ctg.cn/article/17546')
record(2023, 'topic', 3000000, '小红书相关笔记近 300 万篇', '听劝', 'https://www.36kr.com/p/2580207906448773')
record(2024, 'topic', 680000, '小红书相关跟帖超 68 万，同一事件不同写法', 'City不City啊 city不city', 'https://jingdaily.com/wechat/brat-dreamcore-2024-buzzwords-china')
record(2023, 'topic', 200000, 'TikTok 相关创作约 20 万条，含境外', '科目三', 'https://www.jpchinapress.com/static/content/SS/2023-12-19/1186634981843176043.html')
record(2026, 'topic', 980000, '抖音“爱你老己明天见”相关话题参与超 98 万人次', '爱你老己', 'https://btrb.baotounews.com.cn/paper/pc/content/202602/05/content_203808.html')
record(2021, 'topic', 40000, '豆瓣社会性死亡小组超 4 万帖', '社死', 'https://www.thepaper.cn/newsDetail_forward_12600153')
record(2022, 'topic', 500000, '知乎相关话题讨论超过 50 万', '躺平', 'https://pdf.hanspub.org/ass20221000000_82521362.pdf#page=2')
record(2018, 'list', null, 'B站年度弹幕前列', '前方高能', 'https://tech.sina.com.cn/i/2018-12-27/doc-ihqhqcis0756592.shtml')
record(2020, 'list', null, 'B站年度弹幕前五', '双厨狂喜', 'https://www.jiemian.com/article/5343756.html')
record(2020, 'list', null, '年度十大网络用语，含常见简称或变体', '奥利给 集美 秋天的第一杯奶茶', 'https://www.moe.gov.cn/jyb_xwfb/gzdt_gzdt/s5987/202012/t20201204_503560.html')
record(2020, 'list', null, '《语言文字周报》年度用语及常用缩写', '内卷 凡尔赛文学 打工人 社死', 'https://m.thepaper.cn/newsDetail_forward_10416962')
record(2021, 'list', null, '年度十大网络用语', 'YYDS 躺平 破防 绝绝子 我看不懂，但我大受震撼', 'https://dxs.moe.gov.cn/zx/a/jj/211207/1739940.shtml')
record(2022, 'list', null, '新华网年度盘点，含同一表达变体', '栓Q 我真的会谢 退退退 退！退！退！ 电子榨菜 雪糕刺客', 'https://www.news.cn/politics/2023-01/09/c_1129266013.htm')
record(2022, 'list', null, '《语言文字周报》流行语中的用例', '老六 雪糕刺客', 'https://www.thepaper.cn/newsDetail_forward_21092208')
record(2023, 'list', null, '年度十大网络用语', '命运的齿轮开始转动 特种兵式旅游 显眼包 多巴胺穿搭', 'https://www.news.cn/2023-12/12/c_1130022011.htm')
record(2024, 'list', null, '《咬文嚼字》年度流行语及变体', '硬控 松弛感 city不city 小孩哥', 'https://www.btdsss.gov.cn/c/2024-12-04/898447.shtml')
record(2025, 'list', null, '年度流行语盘点', '助我破鼎 来财', 'https://www.news.cn/book/20251212/83e4aed3aff145959bf5a06243280302/c.html')

const empty = Object.freeze([])
export function qualifies(samples) {
  return samples.some(s=>s.type==='text' && Number.isSafeInteger(s.count)
    && s.count>=MIN_TEXTS && /^https:\/\//.test(s.url))
}

export function reachFor(title,classic,totals) {
  const sources=reports.get(title) || empty
  const samples=comments.get(title) || empty
  const known=recognized.get(title) || supplement(title)?.recognition || null
  const matchedPosts=samples.reduce((n,s)=>n+s.matchedPosts,0)
  const total=totals?.get(title) ?? null
  const measured=qualifies(sources) || (total?.count??0)>=MIN_USES
  const low=!!total && total.count<MIN_USES && !measured && !classic
  const count=corpusCount(title)
  return {measured,low,total,sources,samples,known,matchedPosts,corpus:count==null?null:{count,url:corpusUrl}}
}
