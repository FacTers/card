@echo off
chcp 65001 >nul

rem Руденко Имя Отчество, группа 4СИС22, вариант 1

md FS\DOCN
md FS\MOUSEN
md FS\PRACTICE\DOCSN

rem файл 1.txt - ФИО, лежит в MOUSEN
>FS\MOUSEN\1.txt echo Руденко Имя Отчество

rem файл 2.txt - возраст, лежит в DOCSN
>FS\PRACTICE\DOCSN\2.txt echo 20

rem дерево папок с файлами
tree FS /f
pause
