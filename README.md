# LightSite

LightSite 是一个纯静态的应用展示与下载站点。应用资料、历史 Release 记录和最新安装包均从 GitHub 读取，项目不包含后端、管理端、本地上传目录或本地下载目录。

## 使用

在项目目录启动任意静态文件服务器，例如：

```bash
python -m http.server 8000
```

然后访问：

- 首页：`http://127.0.0.1:8000/index.html`
- 应用：`http://127.0.0.1:8000/apps.html`
- 关于：`http://127.0.0.1:8000/about.html`

直接打开 `index.html` 也可以浏览页面，但部分浏览器会限制本地文件页面访问 GitHub API，因此建议使用静态服务器。

## 发布应用

1. 在对应 GitHub 仓库创建 Release。
2. 将安装包添加为 Release asset。
3. 网站会从 GitHub API 读取仓库、Topics、Stars、语言、更新时间及全部 Release 记录。
4. 所有 asset 下载地址会自动拼接 `https://gh-proxy.com/` 进行加速。

详情页会分别识别 Release 中的 Windows `.exe` 和 macOS `.dmg` 安装包。`latest.json`、`.sig` 和 `.app.tar.gz` 等自动更新文件不会显示为用户下载入口。

应用仓库列表位于 `src/js/app.js` 顶部的 `apps` 数组。添加应用只需填写站内 ID、图标文字和 GitHub 仓库路径：

```javascript
{ id: 'yourapp', iconPath: 'src/assets/icons/yourapp.png', githubRepo: 'owner/repository' }
```

GitHub API 会同时尝试多个镜像和 GitHub 官方接口。成功结果在浏览器中缓存 30 分钟；网络临时不可用时，页面会继续使用上一次成功读取的数据。

## 文件

```text
LightSite/
|-- index.html
|-- apps.html
|-- about.html
|-- src/
|   |-- assets/icons/
|   |-- css/style.css
|   `-- js/app.js
|-- README.md
`-- LICENSE
```

## License

MIT
