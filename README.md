# 长白山 · 天池与北坡 ｜ Changbai Mountain

[进入网页版](https://ironadd.github.io/changbaishan-3d/)　·　[下载 Blender 工程与 GLB](https://github.com/ironadd/changbaishan-3d/releases/latest/download/changbaishan-3d-models.zip)　·　[发行记录](https://github.com/ironadd/changbaishan-3d/releases)

从北坡观景台俯瞰天池，沿湖岸寻找闼门下泄的乘槎河。再到聚龙温泉群，穿过谷地里的木栈道，到长白瀑布前看水雾。

[![长白山 · 天池与北坡 ｜ Changbai Mountain 实际模型渲染](docs/preview.jpg)](https://ironadd.github.io/changbaishan-3d/)

*预览由 Blender Cycles 渲染。网页版使用 Three.js，实时光照、云层及动态效果与静帧有所不同。*

## 取景点与游览路线

[天池全景](https://ironadd.github.io/changbaishan-3d/#tianchi)　·　[北坡观景台](https://ironadd.github.io/changbaishan-3d/#terrace)　·　[西侧山脊](https://ironadd.github.io/changbaishan-3d/#ridge)　·　[天池水面](https://ironadd.github.io/changbaishan-3d/#lakeside)　·　[闼门与乘槎河](https://ironadd.github.io/changbaishan-3d/#outlet)　·　[聚龙温泉群](https://ironadd.github.io/changbaishan-3d/#julong)　·　[观瀑栈道](https://ironadd.github.io/changbaishan-3d/#fallsWalk)　·　[长白瀑布](https://ironadd.github.io/changbaishan-3d/#waterfall)

「北坡登顶栈道」约 122 米。「聚龙泉至长白瀑布」约 600 米，经过人工设计的折返段。两条路线分别位于山顶与河谷，切换时镜头会跳转。 距离按模型里的路径计算，和景区实际里程有差异。

- 在支持 WebGL 2 的浏览器里拖动旋转，滚轮或双指缩放。按左右方向键切换机位，按 `H` 隐藏或恢复界面。可复制地址分享当前机位。
- 「巡游」会依次飞往不同景点，拖动即可中断。可切换日出、晴昼和晚霞，调整云量和积雪。
- 「徒步」沿预设路线移动，可选「自动前行」，也可拖动高度曲线跳到途中。用 `W` 或 `S` 前后走，`Shift` 加速，拖动环顾，`Esc` 退出。手机可长按方向按钮。

## 地标与参考

在北坡谷地重建约 1,248 米的乘槎河段，长白瀑布按约 68 米落差塑造。网页版用水面反光、岸边色带、火山岩层、瀑布飞沫和泉口蒸汽区分沿途景观。湖色依据离岸距离等因素调制，没有实测水深。池群的位置、数目和矿物色带为示意，河床剖面、山石和栈道有艺术调整。

[![长白瀑布与飞雾，Blender Cycles 渲染](docs/waterfall.jpg)](https://ironadd.github.io/changbaishan-3d/#waterfall)

水系与落差参考[吉林省地震局](https://dzj.jl.gov.cn/ztzl/cbshsztbd/zbstchsdl/)和[长白山管委会](https://www.changbaishan.gov.cn/zjzbs/lyzy/201612/t20161229_208418.html)。观瀑路线与景观对照了[管委会北坡图文](https://www.changbaishan.gov.cn/zbsly/lyzn/bpgl/202007/t20200709_210136.html)、[景区资料](https://www.cbmt.com.cn/wap/index.php/cn/Product/view/id/39.html)和[北坡沿途照片](https://www.hichinaguide.com/zh/changbai-mountain/north-slope/)。

在线场景覆盖约 36.9 × 36.9 千米，以 [Copernicus DEM GLO-30](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM) 约 30 米间距的数字表面模型为基础，投影至局部平面，重采样至 24 米间距。近景细分和程序纹理增加了视觉细节，原始测量精度没有提高。

本项目由 AI 辅助编程与建模。实景照片仅用于目视参考，未打包或用作贴图。取景点海拔为场景估算值，仅供视觉游览与创作，请勿用于导航、测绘或边界认定。

## 下载与编辑

解压发行包，用 Blender 5.3 打开 `changbaishan-3d.blend`，按数字键盘 0 进入相机视图，按 F12 渲染。贴图已内嵌。也可单独导入 `changbaishan-3d.glb`，内含 8 个预设相机，约 158.4 万个三角面。GLB 中 +X 朝东、+Y 朝上、−Z 朝北，每单位为一米，原点高程取 2,189 米。

GLB 包含近景与标准材质。Blender 另配灯光、天空与远景山体。下载模型为静态版本，动态天气、粒子与交互逻辑保留在网页版中。

同系列还有 [峨眉山](https://github.com/ironadd/emeishan-3d)　·　[华山](https://github.com/ironadd/huashan-3d)　·　[黄山](https://github.com/ironadd/huangshan-3d)

## 本地运行与重新生成

使用 Node.js 20.19+ 或 22.12+。常规运行只需要仓库已有的资源。

```sh
npm ci
npm run dev
```

`npm test` 检查地形、网格索引、步行净空及横竖屏机位间的路径。`npm run build` 先运行测试，再将可部署的网页写入 `dist/`。

```sh
npm run export
blender -b --factory-startup -P tools/blender_scene.py -- --glb exports/changbaishan-3d.glb
```

输出位于 `exports/`。生成题字需要本地中文字体。重新构建地形和程序纹理时需 Python 3、NumPy、SciPy 和 Pillow。高程脚本从 [AWS Open Data](https://registry.opendata.aws/copernicus-dem/) 下载所需的公开原始瓦片并缓存。

```sh
python -m pip install numpy scipy pillow
python tools/terrain.py
python tools/shade.py
python tools/stone.py
```

## 许可与署名

原创代码、程序生成的原创造型和纹理采用 [MIT](LICENSE)。Three.js 的许可见 [THREE-LICENSE.txt](public/THREE-LICENSE.txt)。

高程数据、由其派生的山体和山影仍适用 [Copernicus 原许可与署名要求](public/DATA.txt)。转发包含地形的网页、GLB 或 Blender 工程时，请同时保留许可、署名和免责声明。完整数据条款见 [Copernicus DEM GLO-30 许可原文](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf)。

produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.
