# 小吃摊

小吃摊的点评网页，主体是一张可以拖动和缩放的地图。访客在地图上找摊位、看评分、写评价；管理员在后台画地图、给摊主分配摊位，发布以后访客才看得到。

![访客打开网页看到的地图和摊位列表](docs/map.png)

截图里的摊主、价格和评价都是示例。

## 访客看到的

- 遮阳棚放下来的摊位正在营业。拖动时间刻度，可以看其他时间有哪些摊位开着。
- 可以按名字、菜品或摊位号搜索，按种类筛选，按评分、人均或离校门的远近排序。
- 写评价时拖动刻度打分，不需要注册。

![打开一个摊位，地图移过去并把它圈出来](docs/stall.png)

![手机上的四个画面：打开网页、拉起列表、摊位详情、深色模式](docs/phone.png)

## 后台

画地图：按住拖动，一次排出一整排摊位，编号自动接着往下排。还可以画道路、区域、文字和设施，也可以把平面图或卫星图的截图垫在下面照着描。

![后台：按住拖动，排出一排摊位](docs/draw.png)

分配摊位：把摊主从名单拖到摊位上。把一个摊位拖到另一个上，两家对调。

![后台：把摊主拖到摊位上](docs/assign.png)

## 在电脑上打开

需要 Node.js，在 26 版上测试过。

1. 安装：

   ```bash
   npm install
   ```

2. 建一个存密码的文件，再把里面的 `ADMIN_PASSWORD` 改成自己的密码。这个文件不会进 git。

   ```bash
   cp -n .dev.vars.example .dev.vars
   ```

3. 启动：

   ```bash
   npm run dev
   ```

然后打开 <http://127.0.0.1:4180>。后台在 <http://127.0.0.1:4180/admin>，用刚才的密码登录。地图一开始是空的，可以自己画，也可以先放入示例。

## 示例数据

示例里的摊主、价格和评价都是编的，网页上标着“示例”。评价只有分数、花费和菜品，没有文字。

放入示例（要先运行 `npm run dev`）：

```bash
npm run sample
```

清除示例：在后台的“设置”里点“清除示例数据”，或者运行：

```bash
npm run sample -- --clear
```

## 数据怎么存

- 地图分草稿和已发布两份。后台的修改会自动存进草稿，按“发布”后替换访客看到的那一份。
- 摊主站在哪个摊位，记在地图里，所以会和地图一起发布。
- 同一个浏览器对同一个摊主只能有一条评价，可以修改或删除。
- 营业时间一律按北京时间计算，可以过午夜，例如 17:00–01:00。
- 摊主的联系方式和备注只有后台能看到。

## 文件夹

| 位置 | 内容 |
| --- | --- |
| `src/public` | 访客看到的网页 |
| `src/admin` | 后台，其中 `editor` 是地图编辑器 |
| `src/map` | 地图的绘制、镜头和手势 |
| `src/shared` | 网页和服务器共用的部分：地图格式、种类和颜色、营业时间、示例 |
| `src/styles` | 设计系统的颜色、字号、控件和动效 |
| `worker` | 服务器接口（Cloudflare Worker） |
| `migrations` | 数据库的表 |

## 检查

```bash
npm test
```

```bash
npm run build
```

`tests/api.e2e.ts` 会从头到尾试一遍接口，并且**清空它连接的数据库**，所以它不肯在平时用的 4180 端口上运行。要用它，先另开一份：

```bash
export PORT=4190 STATE_DIR=/tmp/snackandstall-test && npx wrangler d1 migrations apply DB --local --persist-to "$STATE_DIR" && npx vite
```

再在另一个终端里运行：

```bash
PORT=4190 node --test tests/api.e2e.ts
```

## 上线

需要一个 Cloudflare 账号。下面三步只做一次。

1. 登录：

   ```bash
   npx wrangler login
   ```

2. 建数据库：

   ```bash
   npx wrangler d1 create snackandstall
   ```

   把得到的编号填进 `wrangler.jsonc` 的 `database_id` 和 `cloudflare.config.ts` 的 `id`，两处要一样。

3. 上传，再设后台密码。设密码之前，后台登录不了，也没有别人能进：

   ```bash
   npm run deploy
   ```

   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   ```

以后每次更新只需要运行 `npm run deploy`。
