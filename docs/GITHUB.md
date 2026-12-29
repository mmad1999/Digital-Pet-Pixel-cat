# Put the project on GitHub with Git Bash

## 1. Make an empty repository on GitHub

1. Go to <https://github.com> and sign in.
2. Click **+** (top right) → **New repository**.
3. Repository name: `Digital-Pet-Pixel-cat`.
4. Choose **Public**.
5. Do **not** tick "Add a README file", ".gitignore" or "license". The project already has them.
6. Click **Create repository**.

Now GitHub shows you a page with commands. Keep it open.

## 2. Open Git Bash in the project folder

Right-click inside the project folder → **Open Git Bash here**.

Or start Git Bash and type:

```
cd ~/Documents/Digital-Pet-Pixel-cat
```

Check that you are in the right place:

```
ls
```

You must see `README.md`, `docs`, `web`, `tools`, `art`.

## 3. Tell Git your name and email

Use the email of your GitHub account:

```
git config --global user.name "Mohammad Tirandaz"
git config --global user.email "your-email@example.com"
```

## 4. Connect the folder to GitHub and push

```
git remote add origin https://github.com/MohammadTirandaz/Digital-Pet-Pixel-cat.git
git branch -M main
git push -u origin main
```

Replace `MohammadTirandaz` with your real GitHub user name.

Git asks for your GitHub user name and password.
GitHub does not accept your normal password for Git.
Use a **token**:

1. GitHub → your picture → **Settings** → **Developer settings**.
2. **Personal access tokens** → **Tokens (classic)** → **Generate new token (classic)**.
3. Tick the `repo` box, set a name, click **Generate**.
4. Copy the token and paste it as the password.

## 5. Turn on the web demo (GitHub Pages)

1. Open your repository on GitHub.
2. **Settings** → **Pages**.
3. Under **Build and deployment** → **Source**, choose **GitHub Actions**.
4. Go to the **Actions** tab and wait for "Deploy demo" to finish (green tick).

The demo is then at:

```
https://<your-github-name>.github.io/Digital-Pet-Pixel-cat/
```

## 6. Later changes

After you change a file:

```
git add -A
git commit -m "Short note about the change"
git push
```

The demo on GitHub Pages updates by itself.
