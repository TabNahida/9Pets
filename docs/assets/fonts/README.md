# Website fonts

The [site stylesheet](../../css/site.css) selects the available fonts automatically.
Chinese navigation, story dialogue and headings prefer STZhongsong (华文中宋).
Small controls and captions prefer Source Han Sans or its [Noto equivalent](https://blog.adobe.com/en/publish/2021/04/08/source-han-sans-goes-variable).
Latin text prefers Didot. The choices follow [游戏研究社's discussion of the game's typography](https://finance.sina.cn/tech/2023-11-06/detail-imztquwe8843628.d.html).
The site uses STZhongsong and Didot from local installations only.

All three bundled fallbacks are licensed under the SIL Open Font License 1.1.

| File | Origin | License |
| --- | --- | --- |
| TheanoDidot-Regular.ttf | Alexey Kryukov's [Theano Didot](https://ctan.org/pkg/theanodidot), unmodified TrueType Regular from the 2022-09-26 CTAN package | [OFL](TheanoDidot-OFL.txt) |
| 9PetsHanSans.woff2 | Subset of Adobe [Source Han Sans CN Regular 2.005](https://github.com/adobe-fonts/source-han-sans/blob/release/SubsetOTF/CN/SourceHanSansCN-Regular.otf) | [OFL](9PetsHanSans-OFL.txt) |
| 9PetsHanSerif.woff2 | Subset of Adobe [Source Han Serif CN Regular 2.003](https://github.com/adobe-fonts/source-han-serif/blob/release/SubsetOTF/CN/SourceHanSerifCN-Regular.otf) | [OFL](9PetsHanSerif-OFL.txt) |

The CJK files contain glyphs used in the site and its catalog. Other characters can use the next available system font. These modified copies are renamed to respect Adobe's reserved font name.

## Rebuild the CJK subsets

Place the two Adobe OTF files linked above in the same folder as the [Sans license](https://github.com/adobe-fonts/source-han-sans/blob/release/LICENSE.txt) saved as `SourceHanSans-OFL.txt` and the [Serif license](https://github.com/adobe-fonts/source-han-serif/blob/release/LICENSE.txt) saved as `SourceHanSerif-OFL.txt`. With FontTools and Brotli available, run the following from the repository root.

```sh
python tools/build_site_fonts.py path/to/font-sources
```
