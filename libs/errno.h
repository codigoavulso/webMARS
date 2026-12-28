#ifndef WEBMARS_ERRNO_H
#define WEBMARS_ERRNO_H

#define EDOM   33
#define EILSEQ 84
#define ERANGE 34

int _webmars_errno = 0;
#define errno _webmars_errno

#endif
